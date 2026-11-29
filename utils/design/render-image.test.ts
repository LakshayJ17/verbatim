import { describe, it, expect } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderDesignPng, renderDesignSvg, UnsupportedTextError } from "./render-image";
import sharp from "sharp";
import { FORMAT_PRESETS, type FormatPresetId } from "./presets";
import { DESIGN_STYLES, type StyleId } from "./styles";
import type { DesignConfig, DesignContent } from "./types";

const QUOTE: DesignContent = {
  type: "quote",
  text: "The best way to predict the future is to invent it, and then keep inventing it.",
  speakerName: "Alan Kay",
  sourceTitle: "A long conversation about computing, education and the future of ideas",
};

function config(style: StyleId, format: FormatPresetId, content: DesignContent = QUOTE): DesignConfig {
  const s = DESIGN_STYLES[style];
  return {
    format,
    style,
    palette: s.defaultPalette,
    typography: s.defaultTypography,
    content,
    showAttribution: true,
    showSource: true,
    rendererVersion: 1,
  };
}

/** Set RENDER_DUMP_DIR to write every image out for a visual check. */
const dumpDir = process.env.RENDER_DUMP_DIR;
function dump(name: string, png: Buffer) {
  if (!dumpDir) return;
  mkdirSync(dumpDir, { recursive: true });
  writeFileSync(join(dumpDir, `${name}.png`), png);
}

describe("renderDesignPng", () => {
  it("draws every style at every size, at the exact size", async () => {
    for (const style of Object.keys(DESIGN_STYLES) as StyleId[]) {
      for (const format of Object.keys(FORMAT_PRESETS) as FormatPresetId[]) {
        const png = await renderDesignPng(config(style, format));
        const { format: type, width, height } = await sharp(png).metadata();
        expect({ type, width, height }).toEqual({ type: "png", width: FORMAT_PRESETS[format].width, height: FORMAT_PRESETS[format].height });
        dump(`${style}-${format}`, png);
      }
    }
  }, 60_000);

  it("draws ideas with their label", async () => {
    const insight: DesignContent = {
      type: "insight",
      text: "Small teams that ship every week learn faster than large teams that plan for a quarter, because each release is a real test of an idea.",
      sourceTitle: "How small teams win",
    };
    for (const style of Object.keys(DESIGN_STYLES) as StyleId[]) {
      dump(`insight-${style}`, await renderDesignPng(config(style, "square", insight)));
    }
  }, 30_000);

  it("shapes Devanagari", async () => {
    const hindi: DesignContent = {
      type: "quote",
      text: "क्या आप जानते हैं कि श्रद्धा और विश्वास से ही कार्य सिद्ध होते हैं।",
      speakerName: "वक्ता",
      sourceTitle: "हिंदी पॉडकास्ट",
    };
    for (const style of ["professional", "old_school"] as StyleId[]) {
      dump(`hindi-${style}`, await renderDesignPng(config(style, "square", hindi)));
    }
  });

  it("refuses a quote it can't draw exactly, but tolerates emoji in the title", async () => {
    await expect(renderDesignSvg(config("minimal", "square", { ...QUOTE, text: "Ship it 🚀 today" }))).rejects.toBeInstanceOf(UnsupportedTextError);
    await expect(renderDesignSvg(config("minimal", "square", { ...QUOTE, text: "அன்பே சிவம்" }))).rejects.toBeInstanceOf(UnsupportedTextError);
    const { svg } = await renderDesignSvg(config("minimal", "square", { ...QUOTE, sourceTitle: "🔥 The best talk 🔥" }));
    expect(svg).toContain("<svg");
  });

  it("puts no text in the SVG, only outlines", async () => {
    const { svg } = await renderDesignSvg(config("funky", "square", { ...QUOTE, text: "<script>alert(1)</script> & \"quotes\"" }));
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("alert");
  });
});
