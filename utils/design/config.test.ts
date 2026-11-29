import { describe, it, expect } from "vitest";
import { publishedConfig } from "./config";
import { DESIGN_STYLES } from "./styles";
import type { DesignContent } from "./types";

const STORED: DesignContent = { type: "quote", text: "The checked words.", speakerName: "Speaker", sourceTitle: "Talk" };

describe("publishedConfig", () => {
  it("keeps only the saved format, style and switches; text comes from the database", () => {
    const saved = {
      format: "story",
      style: "funky",
      palette: { background: "#ffffff", text: "#ffffff", accent: "#ffffff", muted: "#ffffff" },
      typography: { quoteFont: "Comic Sans MS", sourceFont: "x", weight: 100, alignment: "right" },
      content: { type: "quote", text: "Words nobody said.", speakerName: "Someone famous", sourceTitle: "Fake" },
      showAttribution: true,
      showSource: false,
    };
    const config = publishedConfig(saved, STORED)!;
    expect(config.format).toBe("story");
    expect(config.style).toBe("funky");
    expect(config.showSource).toBe(false);
    expect(config.content).toEqual(STORED);
    expect(config.palette).toEqual(DESIGN_STYLES.funky.defaultPalette);
    expect(config.typography).toEqual(DESIGN_STYLES.funky.defaultTypography);
  });

  it("refuses unusable saved choices", () => {
    expect(publishedConfig(null, STORED)).toBeNull();
    expect(publishedConfig({ format: "billboard", style: "funky" }, STORED)).toBeNull();
    expect(publishedConfig({ format: "square", style: "__proto__" }, STORED)).toBeNull();
  });

  it("defaults the switches to on", () => {
    const config = publishedConfig({ format: "square", style: "minimal" }, STORED)!;
    expect(config.showAttribution).toBe(true);
    expect(config.showSource).toBe(true);
  });
});
