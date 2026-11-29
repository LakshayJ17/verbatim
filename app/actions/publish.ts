"use server";

import { z } from "zod";
import { randomUUID } from "node:crypto";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { publishedConfig } from "@/utils/design/config";
import { loadDesignContent } from "@/utils/design/design-content";
import { renderDesignPng, UnsupportedTextError } from "@/utils/design/render-image";
import { consumeRateLimit } from "@/utils/rate-limit";
import { revalidatePath } from "next/cache";
import { track } from "@/utils/analytics/track";
import {
  GRAPHICS_BUCKET,
  MODERATED_MESSAGE,
  buildGraphicPath,
  ownedPathFromPublicUrl,
  publicPostBlockReason,
  staleUploads,
  type VerificationStatus,
} from "@/utils/design/sharing";

type Supabase = Awaited<ReturnType<typeof createClient>>;

const idSchema = z.uuid();
const publishVisibilitySchema = z.enum(["public", "unlisted"]);

async function getMember() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || user.is_anonymous) return { supabase, user: null };
  return { supabase, user };
}

/** Loads a design only if it belongs to `userId`. */
async function getOwnedDesign(supabase: Supabase, designId: string, userId: string) {
  const { data } = await supabase
    .from("designs")
    .select("id, user_id, quote_id, insight_id, rendered_image_url, configuration")
    .eq("id", designId)
    .eq("user_id", userId)
    .maybeSingle();
  return data && data.user_id === userId ? data : null;
}

/**
 * True when a moderator took down this content: this design, or another of
 * the user's designs of the same quote or idea (designs.moderated_at, set by
 * the admin actions). The database refuses to publish it either way (the
 * 20261129100000 migration); this only says so before the upload. A read
 * error, such as the column not existing yet, counts as not moderated.
 */
async function isModerated(supabase: Supabase, design: { quote_id: string | null; insight_id: string | null }, userId: string) {
  if (!design.quote_id && !design.insight_id) return false;
  const query = supabase.from("designs").select("id").eq("user_id", userId).not("moderated_at", "is", null).limit(1);
  const { data, error } = await (design.quote_id ? query.eq("quote_id", design.quote_id) : query.eq("insight_id", design.insight_id!));
  return !error && Boolean(data?.length);
}

/**
 * Server-side publish rule: quote designs need a verified quote, insight
 * designs are allowed, and nothing a moderator took down. Returns an error
 * message, or null when allowed.
 */
async function publishBlockReason(
  supabase: Supabase,
  design: { quote_id: string | null; insight_id: string | null },
  userId: string
): Promise<string | null> {
  if (await isModerated(supabase, design, userId)) return MODERATED_MESSAGE;
  if (design.quote_id) {
    const { data: quote } = await supabase
      .from("quotes")
      .select("verification_status, user_id")
      .eq("id", design.quote_id)
      .maybeSingle();
    if (!quote || (quote.user_id && quote.user_id !== userId)) return "Original quote not found.";
    return publicPostBlockReason(quote.verification_status as VerificationStatus);
  }
  if (design.insight_id) {
    const { data: insight } = await supabase
      .from("insights")
      .select("id")
      .eq("id", design.insight_id)
      .maybeSingle();
    return insight ? null : "Original insight not found.";
  }
  return "Content is not eligible for publication.";
}

/**
 * Removes a design's graphic from storage, but only if it sits in this user's
 * folder. Uses the service role: users can't delete from the bucket
 * themselves (20261129100000 migration), or they could swap a checked image
 * for anything else with a still-valid upload token.
 */
async function removeOwnedGraphic(url: string | null | undefined, userId: string) {
  const path = ownedPathFromPublicUrl(url, userId);
  if (!path) return;
  const { error } = await createAdminClient().storage.from(GRAPHICS_BUCKET).remove([path]);
  if (error) console.error("[publish] could not remove graphic:", error.message);
}

/** Uploads younger than this may belong to a publish still in progress. */
const UPLOAD_GRACE_MS = 15 * 60_000;

/**
 * Deletes this user's files that no design points at: uploads from the
 * earlier browser-drawn publishing (a signed upload URL could be used without
 * ever finishing the publish), and any image left behind if a publish failed
 * halfway. Runs before each publish.
 */
async function removeStaleUploads(userId: string) {
  const admin = createAdminClient();
  const folder = `posts/${userId}`;
  const { data: files, error: listError } = await admin.storage
    .from(GRAPHICS_BUCKET)
    .list(folder, { limit: 1000, sortBy: { column: "created_at", order: "asc" } });
  if (listError || !files?.length) return;

  // If the designs can't be read, delete nothing: every file would look unused.
  const { data: designs, error: designError } = await admin
    .from("designs")
    .select("rendered_image_url")
    .eq("user_id", userId)
    .not("rendered_image_url", "is", null);
  if (designError) return;

  const inUse = (designs ?? [])
    .map((d) => ownedPathFromPublicUrl(d.rendered_image_url as string | null, userId))
    .filter((p): p is string => Boolean(p));
  const stale = staleUploads(files, inUse, userId, Date.now(), UPLOAD_GRACE_MS);
  if (!stale.length) return;
  const { error } = await admin.storage.from(GRAPHICS_BUCKET).remove(stale);
  if (error) console.error("[publish] could not remove unfinished uploads:", error.message);
}

/** The database's refusal for content a moderator took down (enforce_post_publish_rules). */
function isModeratedError(error: { message?: string } | null | undefined) {
  return Boolean(error?.message?.includes("MODERATED"));
}

function revalidateSharing(userId: string, postId?: string) {
  revalidatePath("/discover", "page");
  revalidatePath(`/profile/${userId}`, "page");
  if (postId) revalidatePath(`/discover/${postId}`, "page");
}

/**
 * Publishes a saved design. The image is drawn here, on the server, from the
 * quote or idea text stored in the database (utils/design/render-image.ts),
 * so what a post shows is always the checked text: nothing drawn or uploaded
 * by the browser is ever published.
 */
export async function publishDesign(designId: string, visibility: "public" | "unlisted" = "public") {
  const input = z.object({ designId: idSchema, visibility: publishVisibilitySchema }).safeParse({ designId, visibility });
  if (!input.success) return { error: "Invalid publish request." };

  const { supabase, user } = await getMember();
  if (!user) return { error: "Sign in with an account to publish. Guests can't publish." };

  const design = await getOwnedDesign(supabase, input.data.designId, user.id);
  if (!design) return { error: "Design not found." };

  const blocked = await publishBlockReason(supabase, design, user.id);
  if (blocked) return { error: blocked };

  const limit = await consumeRateLimit(supabase, "publish");
  if (!limit.ok) return { error: limit.error };

  // Housekeeping only: a failure here must not stop the publish.
  await removeStaleUploads(user.id).catch((e) =>
    console.error("[publish] unused upload cleanup failed:", e instanceof Error ? e.message : e)
  );

  const loaded = await loadDesignContent(supabase, design, user.id);
  if (loaded.error !== undefined) return { error: loaded.error };
  const config = publishedConfig(design.configuration, loaded.content);
  if (!config) return { error: "This design can't be drawn. Make it again from the quote." };

  let png: Buffer;
  try {
    png = await renderDesignPng(config);
  } catch (e) {
    if (e instanceof UnsupportedTextError) return { error: e.message };
    console.error("[publish] render failed:", e instanceof Error ? e.message : e);
    return { error: "Could not make the image. Try again." };
  }

  // Browsers have no upload rights on this bucket (20261123100000 migration); only the server writes to it.
  const admin = createAdminClient();
  const path = buildGraphicPath(user.id, design.id, randomUUID());
  const { error: uploadError } = await admin.storage.from(GRAPHICS_BUCKET).upload(path, png, { contentType: "image/png", upsert: false });
  if (uploadError) {
    console.error("[publish] image upload failed:", uploadError.message);
    return { error: "Could not save the image. Try again." };
  }

  const imageUrl = admin.storage.from(GRAPHICS_BUCKET).getPublicUrl(path).data.publicUrl;
  const previousUrl = design.rendered_image_url;

  // Only the server sets this column (browsers lost UPDATE on designs).
  const { error: designError } = await admin
    .from("designs")
    .update({ rendered_image_url: imageUrl })
    .eq("id", design.id)
    .eq("user_id", user.id);
  if (designError) {
    console.error("[publish] design image update failed:", designError.code, designError.message);
    await admin.storage.from(GRAPHICS_BUCKET).remove([path]);
    return { error: "Failed to finalize design." };
  }

  /** Puts the previous image back and deletes the new one, when the post can't be saved. */
  const undoImage = async () => {
    await admin.from("designs").update({ rendered_image_url: previousUrl ?? null }).eq("id", design.id).eq("user_id", user.id);
    await admin.storage.from(GRAPHICS_BUCKET).remove([path]);
  };

  const { data: existingPost } = await supabase
    .from("posts")
    .select("id")
    .eq("design_id", design.id)
    .eq("user_id", user.id)
    .maybeSingle();

  let postId: string;
  if (existingPost) {
    const { error: updateError } = await supabase
      .from("posts")
      .update({ visibility: input.data.visibility, updated_at: new Date().toISOString() })
      .eq("id", existingPost.id)
      .eq("user_id", user.id);
    if (updateError) {
      await undoImage();
      if (isModeratedError(updateError)) return { error: MODERATED_MESSAGE };
      console.error("[publish] post update failed:", updateError.code, updateError.message);
      return { error: "Failed to update publication status." };
    }
    postId = existingPost.id;
  } else {
    const { data: inserted, error: insertError } = await supabase
      .from("posts")
      .insert({ user_id: user.id, design_id: design.id, visibility: input.data.visibility })
      .select("id")
      .single();
    if (insertError || !inserted) {
      await undoImage();
      if (isModeratedError(insertError)) return { error: MODERATED_MESSAGE };
      console.error("[publish] post insert failed:", insertError?.code, insertError?.message);
      return { error: "Failed to publish post." };
    }
    postId = inserted.id;
  }

  if (previousUrl && previousUrl !== imageUrl) {
    await removeOwnedGraphic(previousUrl, user.id);
  }

  track(user.id, "post_published", {
    post_id: postId,
    design_id: design.id,
    visibility: input.data.visibility,
    republish: Boolean(existingPost),
  });
  revalidateSharing(user.id, postId);
  return { success: true as const, postId };
}

/**
 * Takes a design out of Discover: the post becomes private and the public
 * image is deleted from storage. Likes and comments stay attached to the
 * private post, so republishing keeps them.
 */
export async function unpublishDesign(designId: string) {
  const parsedId = idSchema.safeParse(designId);
  if (!parsedId.success) return { error: "Design not found." };

  const { supabase, user } = await getMember();
  if (!user) return { error: "Unauthorized." };

  const design = await getOwnedDesign(supabase, parsedId.data, user.id);
  if (!design) return { error: "Design not found." };

  const { data: post } = await supabase
    .from("posts")
    .select("id")
    .eq("design_id", design.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (post) {
    const { error } = await supabase
      .from("posts")
      .update({ visibility: "private", updated_at: new Date().toISOString() })
      .eq("id", post.id)
      .eq("user_id", user.id);
    if (error) return { error: "Failed to unpublish." };
  }

  await removeOwnedGraphic(design.rendered_image_url, user.id);
  if (design.rendered_image_url) {
    await createAdminClient().from("designs").update({ rendered_image_url: null }).eq("id", design.id).eq("user_id", user.id);
  }

  track(user.id, "post_unpublished", { post_id: post?.id ?? null, design_id: design.id });
  revalidateSharing(user.id, post?.id);
  return { success: true as const };
}

export async function deletePost(postId: string) {
  const parsedId = idSchema.safeParse(postId);
  if (!parsedId.success) return { error: "Post not found." };

  const { supabase, user } = await getMember();
  if (!user) return { error: "Unauthorized." };

  const { data: post } = await supabase
    .from("posts")
    .select("id, design_id, user_id")
    .eq("id", parsedId.data)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!post || post.user_id !== user.id) return { error: "Post not found." };

  const { error } = await supabase.from("posts").delete().eq("id", post.id).eq("user_id", user.id);
  if (error) return { error: "Failed to delete post." };

  const design = await getOwnedDesign(supabase, post.design_id, user.id);
  if (design?.rendered_image_url) {
    await removeOwnedGraphic(design.rendered_image_url, user.id);
    await createAdminClient().from("designs").update({ rendered_image_url: null }).eq("id", design.id).eq("user_id", user.id);
  }

  revalidateSharing(user.id, post.id);
  return { success: true as const };
}
