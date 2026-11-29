"use server";

import { z } from "zod";
import { createClient } from "@/utils/supabase/server";
import { DesignConfig } from "@/utils/design/types";
import { designConfigSchema } from "@/utils/design/config";
import { loadDesignContent } from "@/utils/design/design-content";
import { revalidatePath } from "next/cache";
import { track } from "@/utils/analytics/track";
import { consumeRateLimit } from "@/utils/rate-limit";

const saveSchema = z
  .object({
    quote_id: z.uuid().optional(),
    insight_id: z.uuid().optional(),
    configuration: designConfigSchema,
  })
  .refine((v) => Boolean(v.quote_id) !== Boolean(v.insight_id), "Provide exactly one of quote_id or insight_id");

interface SaveDesignParams {
  quote_id?: string;
  insight_id?: string;
  configuration: DesignConfig;
}

/**
 * Saves a design for a quote or insight the user owns. The text, speaker and
 * source title stored in the configuration always come from the database, so
 * a saved design can't misquote its source.
 */
export async function saveDesign(params: SaveDesignParams): Promise<{ id: string; error?: undefined } | { id?: undefined; error: string }> {
  const parsed = saveSchema.safeParse(params);
  if (!parsed.success) return { error: "That design could not be saved. Refresh and try again." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "Sign in to save designs." };
  if (user.is_anonymous) return { error: "Guests can't save designs. Create an account to save and share." };

  const { quote_id, insight_id, configuration } = parsed.data;
  const loaded = await loadDesignContent(supabase, { quote_id, insight_id }, user.id);
  if (loaded.error !== undefined) return { error: loaded.error };
  if (loaded.verificationStatus === "rejected") return { error: "This quote was not found in the transcript, so it can't be used." };
  const { content } = loaded;

  const limit = await consumeRateLimit(supabase, "design_save");
  if (!limit.ok) return { error: limit.error };

  const { data, error } = await supabase
    .from("designs")
    .insert({
      user_id: user.id,
      quote_id: quote_id ?? null,
      insight_id: insight_id ?? null,
      configuration: { ...configuration, content },
    })
    .select("id")
    .single();

  if (error || !data) {
    console.error("[design] save failed:", error?.code, error?.message);
    return { error: "Failed to save design." };
  }

  track(user.id, "design_saved", {
    design_id: data.id,
    type: content.type,
    style: configuration.style,
    format: configuration.format,
  });
  revalidatePath("/library");
  return { id: data.id as string };
}
