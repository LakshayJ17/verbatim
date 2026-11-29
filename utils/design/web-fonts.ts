/**
 * The design fonts for the browser preview: the same families and weights
 * the server draws published images with (fonts.ts, assets/fonts), so the
 * preview matches what gets posted. Not preloaded: a page downloads a file
 * only when a design on it uses that font.
 */
import { Bodoni_Moda, Gelasio, Inter, Noto_Sans_Devanagari, Space_Grotesk } from "next/font/google";
import { SERIF_FAMILIES, fontChain, resolveFontFamily, type FontFamilyId } from "./fonts";

const inter = Inter({
  subsets: ["latin", "latin-ext", "cyrillic", "cyrillic-ext", "greek", "greek-ext", "vietnamese"],
  weight: ["400", "600", "700"],
  display: "swap",
  preload: false,
});
const spaceGrotesk = Space_Grotesk({ subsets: ["latin", "latin-ext", "vietnamese"], weight: ["400", "600", "700"], display: "swap", preload: false });
const gelasio = Gelasio({ subsets: ["latin", "latin-ext", "vietnamese"], weight: ["400", "700"], display: "swap", preload: false });
const bodoniModa = Bodoni_Moda({ subsets: ["latin", "latin-ext"], weight: ["400", "700"], display: "swap", preload: false });
const notoSansDevanagari = Noto_Sans_Devanagari({ subsets: ["devanagari"], weight: ["400", "600", "700"], display: "swap", preload: false });

const FAMILY_CSS: Record<FontFamilyId, string> = {
  inter: inter.style.fontFamily,
  "space-grotesk": spaceGrotesk.style.fontFamily,
  gelasio: gelasio.style.fontFamily,
  "bodoni-moda": bodoniModa.style.fontFamily,
  "noto-sans-devanagari": notoSansDevanagari.style.fontFamily,
};

/** CSS font-family for a design's font stack, in the order the server falls back. */
export function cssFontStack(stack: string): string {
  const main = resolveFontFamily(stack);
  const generic = SERIF_FAMILIES.has(main) ? "serif" : "sans-serif";
  return [...fontChain(main).map((f) => FAMILY_CSS[f]), generic].join(", ");
}
