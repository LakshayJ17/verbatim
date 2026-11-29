/**
 * Which font draws a design, shared by the browser preview (web-fonts.ts) and
 * the server that renders published images (render-image.ts). Both use the
 * same font files, so a preview and its published image match.
 *
 * Pure: no browser or server APIs.
 */

export type FontFamilyId = "inter" | "space-grotesk" | "gelasio" | "bodoni-moda" | "noto-sans-devanagari";

/** Families a style can name as its main font. */
export type MainFontFamilyId = Exclude<FontFamilyId, "noto-sans-devanagari">;

/** Weights bundled for each family (assets/fonts and the next/font declarations). */
export const FONT_WEIGHTS: Record<FontFamilyId, readonly number[]> = {
  inter: [400, 600, 700],
  "space-grotesk": [400, 600, 700],
  gelasio: [400, 700],
  "bodoni-moda": [400, 700],
  "noto-sans-devanagari": [400, 600, 700],
};

/**
 * Tried in order for characters the main font lacks: Devanagari (Hindi,
 * Marathi, Nepali), then Inter for Latin, Greek and Cyrillic the display
 * fonts don't cover. Text needing anything else can't be drawn on the server.
 */
export const FALLBACK_FAMILIES: readonly FontFamilyId[] = ["noto-sans-devanagari", "inter"];

export const SERIF_FAMILIES: ReadonlySet<FontFamilyId> = new Set(["gelasio", "bodoni-moda"]);

/** Names in a CSS font stack, and the bundled family each one maps to. */
const FAMILY_NAMES: Record<string, MainFontFamilyId> = {
  inter: "inter",
  "system-ui": "inter",
  "-apple-system": "inter",
  "sans-serif": "inter",
  "space grotesk": "space-grotesk",
  gelasio: "gelasio",
  georgia: "gelasio",
  serif: "gelasio",
  "bodoni moda": "bodoni-moda",
  "bodoni mt": "bodoni-moda",
  didot: "bodoni-moda",
};

/**
 * The bundled family for a CSS font stack such as "Georgia, serif": the first
 * name in the stack that maps to one. Unknown stacks get Inter.
 */
export function resolveFontFamily(stack: string | null | undefined): MainFontFamilyId {
  for (const raw of (stack ?? "").split(",")) {
    const name = raw.trim().replace(/^["']|["']$/g, "").toLowerCase();
    const id = FAMILY_NAMES[name];
    if (id) return id;
  }
  return "inter";
}

/** The main family followed by the fallbacks, without repeats. */
export function fontChain(main: MainFontFamilyId): FontFamilyId[] {
  return [main, ...FALLBACK_FAMILIES.filter((f) => f !== main)];
}

/** A CSS font-weight value as a number from 1 to 1000. Anything unreadable is 400. */
export function parseWeight(weight: number | string | null | undefined): number {
  if (weight === "bold") return 700;
  const n = typeof weight === "number" ? weight : Number(weight);
  return Number.isFinite(n) && n >= 1 && n <= 1000 ? n : 400;
}

/** The weight CSS font matching would pick from `available` for `wanted`. */
export function matchWeight(available: readonly number[], wanted: number): number {
  const sorted = [...available].sort((a, b) => a - b);
  if (sorted.includes(wanted)) return wanted;
  const below = sorted.filter((w) => w < wanted).reverse();
  const above = sorted.filter((w) => w > wanted);
  if (wanted >= 400 && wanted <= 500) {
    // Heavier up to 500 first, then lighter, then heavier past 500.
    const upTo500 = above.filter((w) => w <= 500);
    return upTo500[0] ?? below[0] ?? above[0];
  }
  return wanted < 400 ? (below[0] ?? above[0]) : (above[0] ?? below[0]);
}
