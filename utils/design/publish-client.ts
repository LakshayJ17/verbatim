"use client";

/**
 * Client side of publishing, shared by the creator and the quote gallery.
 *
 * The published image is drawn on the server from the stored quote
 * (app/actions/publish.ts), never uploaded from here. The browser still draws
 * the design for downloads and sharing, which stay on the user's device.
 */
import { saveDesign } from "@/app/actions/design";
import { publishDesign } from "@/app/actions/publish";
import { exportDesignToPngBlob } from "./export";
import { FORMAT_PRESETS } from "./presets";
import type { DesignConfig, ContentType } from "./types";

export type PublishVisibility = "public" | "unlisted";

/** Renders the on-page design node to a full-size PNG blob, for downloading or sharing. */
export function renderDesignBlob(canvasId: string, config: Pick<DesignConfig, "format">): Promise<Blob> {
  const preset = FORMAT_PRESETS[config.format];
  return exportDesignToPngBlob(canvasId, preset.width, preset.height);
}

/** Publishes an already saved design. Throws an Error with a user-facing message on failure. */
export async function publishSavedDesign({ designId, visibility }: { designId: string; visibility: PublishVisibility }): Promise<{ postId: string }> {
  const result = await publishDesign(designId, visibility);
  if ("error" in result && result.error) throw new Error(result.error);
  if (!("postId" in result) || !result.postId) throw new Error("Could not publish. Try again.");
  return { postId: result.postId };
}

/** Saves the design (unless `designId` is given) and publishes it. Returns both ids. */
export async function saveAndPublishDesign({
  content,
  config,
  visibility,
  designId,
}: {
  content: { type: ContentType; id: string };
  config: DesignConfig;
  visibility: PublishVisibility;
  designId?: string | null;
}): Promise<{ designId: string; postId: string }> {
  let id = designId ?? null;
  if (!id) {
    const saved = await saveDesign({
      quote_id: content.type === "quote" ? content.id : undefined,
      insight_id: content.type === "insight" ? content.id : undefined,
      configuration: config,
    });
    if (saved.error || !saved.id) throw new Error(saved.error ?? "Could not save the design.");
    id = saved.id;
  }
  const { postId } = await publishSavedDesign({ designId: id, visibility });
  return { designId: id, postId };
}

/** Absolute link to a post, for copying or sharing. */
export function postUrl(postId: string): string {
  return new URL(`/discover/${postId}`, window.location.origin).toString();
}

/** Triggers a browser download of a blob. */
export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
