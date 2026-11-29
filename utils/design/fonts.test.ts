import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { FONT_WEIGHTS, fontChain, matchWeight, parseWeight, resolveFontFamily, type FontFamilyId } from "./fonts";
import { DESIGN_STYLES } from "./styles";

describe("resolveFontFamily", () => {
  it("maps every style's fonts to a bundled family", () => {
    const expected = {
      minimal: ["inter", "inter"],
      professional: ["inter", "inter"],
      funky: ["space-grotesk", "space-grotesk"],
      old_school: ["gelasio", "inter"],
      cinematic: ["bodoni-moda", "inter"],
    };
    for (const [id, style] of Object.entries(DESIGN_STYLES)) {
      expect([resolveFontFamily(style.defaultTypography.quoteFont), resolveFontFamily(style.defaultTypography.sourceFont)]).toEqual(
        expected[id as keyof typeof expected]
      );
    }
  });

  it("understands stacks saved before the fonts were bundled", () => {
    expect(resolveFontFamily("system-ui, -apple-system, sans-serif")).toBe("inter");
    expect(resolveFontFamily("Georgia, serif")).toBe("gelasio");
    expect(resolveFontFamily("Didot, Bodoni MT, serif")).toBe("bodoni-moda");
    expect(resolveFontFamily("'Space Grotesk', system-ui")).toBe("space-grotesk");
    expect(resolveFontFamily("Comic Sans MS")).toBe("inter");
    expect(resolveFontFamily(undefined)).toBe("inter");
  });

  it("falls back to Devanagari, then Inter", () => {
    expect(fontChain("gelasio")).toEqual(["gelasio", "noto-sans-devanagari", "inter"]);
    expect(fontChain("inter")).toEqual(["inter", "noto-sans-devanagari"]);
  });
});

describe("weights", () => {
  it("picks the weight CSS font matching would", () => {
    expect(matchWeight([400, 600, 700], 600)).toBe(600);
    expect(matchWeight([400, 700], 600)).toBe(700);
    expect(matchWeight([400, 700], 500)).toBe(400);
    expect(matchWeight([400, 700], 300)).toBe(400);
    expect(matchWeight([400, 700], 900)).toBe(700);
  });

  it("reads CSS weight values", () => {
    expect(parseWeight(600)).toBe(600);
    expect(parseWeight("700")).toBe(700);
    expect(parseWeight("bold")).toBe(700);
    expect(parseWeight("normal")).toBe(400);
    expect(parseWeight(undefined)).toBe(400);
  });

  it("has a font file for every bundled weight", () => {
    for (const [family, weights] of Object.entries(FONT_WEIGHTS) as [FontFamilyId, readonly number[]][]) {
      for (const w of weights) expect(existsSync(join(process.cwd(), "assets/fonts", `${family}-${w}.ttf`))).toBe(true);
    }
  });
});
