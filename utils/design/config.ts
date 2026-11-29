/**
 * Validation for saved design configurations, and the configuration a
 * published image is drawn from. Pure, so it is shared by the save and
 * publish server actions and easy to test.
 */
import { z } from "zod";
import { FORMAT_PRESETS, type FormatPresetId } from "./presets";
import { DESIGN_STYLES, type StyleId } from "./styles";
import type { DesignConfig, DesignContent } from "./types";

const formatId = z.enum(Object.keys(FORMAT_PRESETS) as [FormatPresetId, ...FormatPresetId[]]);
const styleId = z.enum(Object.keys(DESIGN_STYLES) as [StyleId, ...StyleId[]]);
const colour = z.string().max(64).regex(/^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\)|[a-z]+)$/i);
const font = z.string().max(200).regex(/^[\w\s,"'-]+$/);

/** What saveDesign accepts from the browser. */
export const designConfigSchema = z.object({
  format: formatId,
  style: styleId,
  palette: z.object({ background: colour, text: colour, accent: colour, muted: colour }),
  typography: z.object({
    quoteFont: font,
    sourceFont: font,
    weight: z.union([z.number().int().min(100).max(1000), z.string().max(16)]),
    alignment: z.enum(["left", "center", "right"]),
  }),
  // Content is replaced with the stored quote or insight; it is only shape-checked here.
  content: z.object({
    type: z.enum(["quote", "insight"]),
    text: z.string().max(5000),
    sourceTitle: z.string().max(500),
    speakerName: z.string().max(200).optional(),
  }),
  showAttribution: z.boolean(),
  showSource: z.boolean(),
  rendererVersion: z.number().int().min(1).max(100),
});

/** The choices a published image keeps from a saved design. */
const publishedChoices = z.object({
  format: formatId,
  style: styleId,
  showAttribution: z.boolean().optional(),
  showSource: z.boolean().optional(),
});

/**
 * The configuration a published image is drawn from: the saved format, style
 * and attribution switches, the style's own colours and fonts, and `content`
 * read from the database. Nothing else in a saved configuration is trusted,
 * since a design row can be written without going through saveDesign.
 * Returns null when the saved choices are unusable.
 */
export function publishedConfig(saved: unknown, content: DesignContent): DesignConfig | null {
  const parsed = publishedChoices.safeParse(saved);
  if (!parsed.success) return null;
  const style = DESIGN_STYLES[parsed.data.style];
  return {
    format: parsed.data.format,
    style: parsed.data.style,
    palette: style.defaultPalette,
    typography: style.defaultTypography,
    content,
    showAttribution: parsed.data.showAttribution ?? true,
    showSource: parsed.data.showSource ?? true,
    rendererVersion: 1,
  };
}
