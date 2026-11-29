/**
 * The words a design shows, read from the database: shared by saving a
 * design and drawing its published image, so neither trusts text sent by
 * the browser.
 */
import type { createClient } from "@/utils/supabase/server";
import type { DesignContent } from "./types";
import type { VerificationStatus } from "./sharing";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Supabase returns embedded relations as an object or a one-item array depending on the FK shape. */
function pickSource(analyses: unknown): { title?: string; creator_name?: string } | undefined {
  const a = Array.isArray(analyses) ? analyses[0] : analyses;
  const s = a && typeof a === "object" ? (a as { sources?: unknown }).sources : undefined;
  const src = Array.isArray(s) ? s[0] : s;
  return src && typeof src === "object" ? (src as { title?: string; creator_name?: string }) : undefined;
}

export type LoadedContent =
  | { content: DesignContent; verificationStatus: VerificationStatus | null; error?: undefined }
  | { error: string; content?: undefined };

/** The text, speaker and source title of the user's own quote or idea. */
export async function loadDesignContent(
  supabase: Supabase,
  ref: { quote_id?: string | null; insight_id?: string | null },
  userId: string
): Promise<LoadedContent> {
  if (ref.quote_id) {
    const { data: quote } = await supabase
      .from("quotes")
      .select("user_id, text, speaker_name, verification_status, analyses(sources(title, creator_name))")
      .eq("id", ref.quote_id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!quote || quote.user_id !== userId) return { error: "Quote not found." };
    const source = pickSource(quote.analyses);
    return {
      content: {
        type: "quote",
        text: quote.text,
        speakerName: quote.speaker_name || source?.creator_name || undefined,
        sourceTitle: source?.title || "Unknown source",
      },
      verificationStatus: (quote.verification_status as VerificationStatus) ?? null,
    };
  }
  if (ref.insight_id) {
    const { data: insight } = await supabase
      .from("insights")
      .select("user_id, summary, analyses(sources(title))")
      .eq("id", ref.insight_id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!insight || insight.user_id !== userId) return { error: "Insight not found." };
    return {
      content: { type: "insight", text: insight.summary ?? "", sourceTitle: pickSource(insight.analyses)?.title || "Unknown source" },
      verificationStatus: null,
    };
  }
  return { error: "Content not found." };
}
