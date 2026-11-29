/**
 * Draws a design to PNG on the server, for publishing.
 *
 * Published images used to be drawn in the creator's browser and uploaded,
 * so anyone could edit the page and post a made-up quote under a real
 * speaker's name. Now the server draws them from the stored quote text.
 *
 * The output mirrors the browser preview (components/creator/renderer.tsx):
 * the same layout numbers (layout.ts), the same font files (fonts.ts), and
 * line breaking written to match the preview's CSS (text-layout.ts). Text is
 * shaped with HarfBuzz, the engine browsers use, so joined letters in
 * scripts such as Devanagari come out right, and drawn as outlines into an
 * SVG that sharp turns into a PNG. No system fonts are involved.
 *
 * Server only: reads font files from disk.
 */
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import type * as HB from "harfbuzzjs";
import type { DesignConfig } from "./types";
import { FORMAT_PRESETS } from "./presets";
import { DESIGN_STYLES } from "./styles";
import {
  ATTRIBUTION_LINE_HEIGHT,
  BASE_LINE_HEIGHT,
  INSIGHT_LABEL,
  QUOTE_LINE_HEIGHT,
  computeLayout,
  textWrapMode,
} from "./layout";
import { FONT_WEIGHTS, fontChain, matchWeight, parseWeight, resolveFontFamily, type FontFamilyId, type MainFontFamilyId } from "./fonts";
import { clampLines, graphemes, wrapText } from "./text-layout";

/** Shown when the quote has characters none of the bundled fonts can draw. */
export const UNSUPPORTED_TEXT_MESSAGE =
  "This text has characters a posted image can't show yet, such as emoji or a script other than Latin, Greek, Cyrillic or Devanagari. You can still download the image.";

export class UnsupportedTextError extends Error {
  constructor(readonly characters: string[]) {
    super(UNSUPPORTED_TEXT_MESSAGE);
    this.name = "UnsupportedTextError";
  }
}

interface LoadedFont {
  /** Short id used in SVG element ids. */
  id: number;
  font: HB.Font;
  upem: number;
  /** Font units, both positive. */
  ascender: number;
  descender: number;
  covers: Set<number>;
  paths: Map<number, string>;
}

interface Engine {
  hb: typeof HB;
  buffer: HB.Buffer;
  fonts: Map<string, Promise<LoadedFont>>;
}

let enginePromise: Promise<Engine> | null = null;

function getEngine(): Promise<Engine> {
  if (!enginePromise) {
    enginePromise = import("harfbuzzjs").then((hb) => ({ hb, buffer: new hb.Buffer(), fonts: new Map() }));
    enginePromise.catch(() => {
      enginePromise = null;
    });
  }
  return enginePromise;
}

function loadFont(engine: Engine, family: FontFamilyId, wanted: number): Promise<LoadedFont> {
  const weight = matchWeight(FONT_WEIGHTS[family], wanted);
  const key = `${family}-${weight}`;
  let loaded = engine.fonts.get(key);
  if (!loaded) {
    const id = engine.fonts.size;
    // Scoped to assets/fonts so the deployment bundles that folder and nothing
    // else. `key` comes from FONT_WEIGHTS (assets/fonts/{family}-{weight}.ttf).
    loaded = readFile(join(process.cwd(), "assets", "fonts", `${key}.ttf`)).then((data) => {
      const { hb } = engine;
      const face = new hb.Face(new hb.Blob(data), 0);
      const font = new hb.Font(face);
      const extents = font.hExtents();
      return {
        id,
        font,
        upem: face.upem,
        ascender: extents.ascender,
        descender: Math.abs(extents.descender),
        covers: new Set(face.collectUnicodes()),
        paths: new Map(),
      };
    });
    loaded.catch(() => engine.fonts.delete(key));
    engine.fonts.set(key, loaded);
  }
  return loaded;
}

interface TextStyle {
  /** Main font first, then the fallbacks. */
  fonts: LoadedFont[];
  size: number;
  /** Added after every character, in px. */
  letterSpacing: number;
}

async function textStyle(engine: Engine, family: MainFontFamilyId, weight: number, size: number, letterSpacing = 0): Promise<TextStyle> {
  const fonts = await Promise.all(fontChain(family).map((f) => loadFont(engine, f, weight)));
  return { fonts, size, letterSpacing };
}

/** Zero-width characters and variation selectors: never drawn, so never "missing". */
function isIgnorable(cp: number) {
  return cp === 0xad || (cp >= 0x200b && cp <= 0x200f) || cp === 0x2060 || (cp >= 0xfe00 && cp <= 0xfe0f);
}

/** The first font in the style that has every character of `cluster`, or null. */
function fontFor(style: TextStyle, cluster: string): LoadedFont | null {
  const cps = Array.from(cluster, (c) => c.codePointAt(0)!).filter((cp) => !isIgnorable(cp));
  return style.fonts.find((f) => cps.every((cp) => f.covers.has(cp))) ?? null;
}

/** `text` without the characters no font in the style can draw, spaces collapsed. */
function drawableOnly(style: TextStyle, text: string): string {
  return graphemes(text)
    .filter((g) => /^\s+$/.test(g) || fontFor(style, g))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

interface Run {
  font: LoadedFont;
  text: string;
}

/** Splits text into runs that each use one font. Characters no font has go into `missing`. */
function splitRuns(style: TextStyle, text: string, missing: Set<string>): Run[] {
  const runs: Run[] = [];
  for (const g of graphemes(text)) {
    let font = fontFor(style, g);
    if (!font) {
      if (!/^\s+$/.test(g)) missing.add(g);
      font = style.fonts[0];
    }
    const last = runs[runs.length - 1];
    if (last && last.font === font) last.text += g;
    else runs.push({ font, text: g });
  }
  return runs;
}

interface Glyph {
  font: LoadedFont;
  gid: number;
  x: number;
  y: number;
}

/** Shapes `text` from x = 0 on the baseline. Returns its glyphs and advance width. */
function shapeText(engine: Engine, style: TextStyle, text: string, missing: Set<string>): { glyphs: Glyph[]; width: number } {
  const { hb, buffer } = engine;
  const glyphs: Glyph[] = [];
  let x = 0;
  for (const run of splitRuns(style, text, missing)) {
    buffer.clearContents();
    buffer.addText(run.text);
    buffer.guessSegmentProperties();
    hb.shape(run.font.font, buffer);
    const scale = style.size / run.font.upem;
    const infos = buffer.getGlyphInfosAndPositions();
    infos.forEach((g, i) => {
      glyphs.push({ font: run.font, gid: g.codepoint, x: x + (g.xOffset ?? 0) * scale, y: -(g.yOffset ?? 0) * scale });
      x += (g.xAdvance ?? 0) * scale;
      // CSS letter-spacing goes after each character, the last one included.
      if (style.letterSpacing && (i === infos.length - 1 || infos[i + 1].cluster !== g.cluster)) x += style.letterSpacing;
    });
  }
  return { glyphs, width: x };
}

/** Distance from the top of a line box to the baseline, as CSS places it (half-leading). */
function baselineIn(style: TextStyle, lineHeight: number) {
  const main = style.fonts[0];
  const scale = style.size / main.upem;
  const ascent = Math.round(main.ascender * scale);
  const descent = Math.round(main.descender * scale);
  return (lineHeight - (ascent + descent)) / 2 + ascent;
}

/** Hex colours only: every colour comes from DESIGN_STYLES, and this keeps the SVG well formed. */
function svgColor(value: string): string {
  if (!/^#[0-9a-f]{3,8}$/i.test(value)) throw new Error(`Unsupported colour: ${value}`);
  return value;
}

const n = (v: number) => (Math.round(v * 100) / 100).toString();

interface Segment {
  text: string;
  color: string;
}

/** The text of each line drawn, by part of the design. */
export interface DesignLines {
  label: string[];
  body: string[];
  speaker: string[];
  source: string[];
}

/**
 * Lays out and draws `config` at its format's full size. Throws
 * UnsupportedTextError when the quote or idea has characters no bundled
 * font covers.
 */
export async function renderDesignSvg(config: DesignConfig): Promise<{ svg: string; width: number; height: number; lines: DesignLines }> {
  const preset = FORMAT_PRESETS[config.format];
  const style = DESIGN_STYLES[config.style];
  if (!preset || !style) throw new Error("Unknown format or style");
  const W = preset.width;
  const H = preset.height;
  const layout = computeLayout(config);
  const { palette } = config;
  const align = config.typography.alignment;
  const engine = await getEngine();

  const quoteFamily = resolveFontFamily(config.typography.quoteFont);
  const sourceFamily = resolveFontFamily(config.typography.sourceFont);
  const [labelStyle, bodyStyle, speakerStyle, sourceStyle] = await Promise.all([
    textStyle(engine, quoteFamily, 700, layout.labelSize, layout.labelSize * 0.1),
    textStyle(engine, quoteFamily, parseWeight(config.typography.weight), layout.fontSize),
    textStyle(engine, sourceFamily, 600, layout.attributionSize),
    textStyle(engine, sourceFamily, 400, layout.attributionSize),
  ]);

  const missing = new Set<string>();
  const ignored = new Set<string>();
  const measureWith = (s: TextStyle, sink = missing) => (t: string) => shapeText(engine, s, t, sink).width;

  const text = config.content.text.trim();
  const isInsight = config.content.type === "insight";
  const showMarks = config.content.type === "quote" && style.composition.showQuoteMarks;
  // As in the preview: on left-aligned text the opening mark hangs in the margin.
  const hangMark = showMarks && align === "left";
  const OPEN = "\u201C";
  const CLOSE = "\u201D";

  const labelLines = isInsight ? wrapText(INSIGHT_LABEL.toUpperCase(), layout.textWidth, measureWith(labelStyle)) : [];
  const bodyText = showMarks ? `${hangMark ? "" : OPEN}${text}${CLOSE}` : text;
  const bodyLines = wrapText(bodyText, layout.textWidth, measureWith(bodyStyle), textWrapMode(text, layout));
  // The quote must be drawn exactly or not at all.
  if (missing.size) throw new UnsupportedTextError([...missing]);

  // Names and titles are context, not the quote: skip characters that can't be drawn (often emoji in titles).
  const speaker = config.showAttribution && config.content.speakerName ? drawableOnly(speakerStyle, config.content.speakerName) : "";
  const speakerLines = speaker ? wrapText(speaker, layout.textWidth, measureWith(speakerStyle, ignored)) : [];

  // The text block is as wide as its longest line (label, text, speaker) and centred.
  const widest = Math.max(
    0,
    ...labelLines.map(measureWith(labelStyle)),
    ...bodyLines.map(measureWith(bodyStyle)),
    ...speakerLines.map(measureWith(speakerStyle, ignored))
  );
  const columnWidth = widest > 0 ? Math.min(layout.textWidth, Math.ceil(widest) + 2) : layout.textWidth;

  const border = style.composition.borderRules?.width ?? 0;
  const radius = style.composition.borderRules?.radius ?? 0;
  const { padding } = layout;
  const innerX = border + padding.left;
  const innerY = border + padding.top;
  const innerW = W - 2 * border - padding.left - padding.right;
  const innerH = H - 2 * border - padding.top - padding.bottom;
  const colW = Math.min(columnWidth, Math.max(innerW, 0));
  const colX = innerX + (innerW - colW) / 2;

  const source =
    config.showAttribution && config.showSource && config.content.sourceTitle ? drawableOnly(sourceStyle, config.content.sourceTitle) : "";
  const sourceLines = source ? clampLines(wrapText(source, colW, measureWith(sourceStyle, ignored)), 2, colW, measureWith(sourceStyle, ignored)) : [];

  // Heights, top to bottom, as the preview's boxes stack.
  const labelLH = BASE_LINE_HEIGHT * layout.labelSize;
  const bodyLH = QUOTE_LINE_HEIGHT * layout.fontSize;
  const attrLH = ATTRIBUTION_LINE_HEIGHT * layout.attributionSize;
  const attrGap = layout.attributionSize * 0.25;
  const attrMargin = Math.round(layout.fontSize * 0.8);
  const attrItems = [speakerLines, sourceLines].filter((lines) => lines.length);
  let total = bodyLines.length * bodyLH;
  if (isInsight) total += labelLines.length * labelLH + layout.fontSize * 0.5;
  if (config.showAttribution) {
    total += attrMargin + attrItems.reduce((h, lines) => h + lines.length * attrLH, 0) + attrGap * Math.max(0, attrItems.length - 1);
  }
  let y = innerY + (innerH - total) / 2;

  const defs = new Map<string, string>();
  const layers: string[] = [];

  /** Draws one line of segments at baseline `baseline`, aligned in the column. */
  const drawLine = (s: TextStyle, segments: Segment[], baseline: number, sink: Set<string>, opacity = 1, startX?: number) => {
    const shaped = segments.map((seg) => ({ ...shapeText(engine, s, seg.text, sink), color: seg.color }));
    const width = shaped.reduce((w, seg) => w + seg.width, 0);
    let x = startX ?? (align === "left" ? colX : align === "right" ? colX + colW - width : colX + (colW - width) / 2);
    for (const seg of shaped) {
      const uses: string[] = [];
      for (const g of seg.glyphs) {
        const id = `g${g.font.id}-${g.gid}`;
        if (!defs.has(id)) {
          let d = g.font.paths.get(g.gid);
          if (d === undefined) {
            d = g.font.font.glyphToPath(g.gid);
            g.font.paths.set(g.gid, d);
          }
          defs.set(id, d);
        }
        if (!defs.get(id)) continue; // spaces have no outline
        // Outlines are in font units with y pointing up.
        const scale = (s.size / g.font.upem).toPrecision(6);
        uses.push(`<use href="#${id}" transform="translate(${n(x + g.x)} ${n(baseline + g.y)}) scale(${scale} -${scale})"/>`);
      }
      if (uses.length) layers.push(`<g fill="${svgColor(seg.color)}"${opacity < 1 ? ` opacity="${opacity}"` : ""}>${uses.join("")}</g>`);
      x += seg.width;
    }
  };

  if (isInsight) {
    const base = baselineIn(labelStyle, labelLH);
    labelLines.forEach((line, i) => drawLine(labelStyle, [{ text: line, color: palette.accent }], y + i * labelLH + base, missing));
    y += labelLines.length * labelLH + layout.fontSize * 0.5;
  }

  const bodyBase = baselineIn(bodyStyle, bodyLH);
  if (hangMark && bodyLines.length) {
    const markWidth = measureWith(bodyStyle)(OPEN);
    drawLine(bodyStyle, [{ text: OPEN, color: palette.accent }], y + bodyBase, missing, 1, colX - markWidth);
  }
  bodyLines.forEach((line, i) => {
    let rest = line;
    const head: Segment[] = [];
    const tail: Segment[] = [];
    if (showMarks && !hangMark && i === 0 && rest.startsWith(OPEN)) {
      head.push({ text: OPEN, color: palette.accent });
      rest = rest.slice(OPEN.length);
    }
    if (showMarks && i === bodyLines.length - 1 && rest.endsWith(CLOSE)) {
      tail.push({ text: CLOSE, color: palette.accent });
      rest = rest.slice(0, -CLOSE.length);
    }
    drawLine(bodyStyle, [...head, { text: rest, color: palette.text }, ...tail], y + i * bodyLH + bodyBase, missing);
  });
  y += bodyLines.length * bodyLH;

  if (config.showAttribution) {
    y += attrMargin;
    const base = baselineIn(speakerStyle, attrLH);
    speakerLines.forEach((line, i) => drawLine(speakerStyle, [{ text: line, color: palette.text }], y + i * attrLH + base, ignored));
    if (speakerLines.length) y += speakerLines.length * attrLH + attrGap;
    const sourceBase = baselineIn(sourceStyle, attrLH);
    sourceLines.forEach((line, i) => drawLine(sourceStyle, [{ text: line, color: palette.muted }], y + i * attrLH + sourceBase, ignored, 0.8));
  }
  if (missing.size) throw new UnsupportedTextError([...missing]);

  // Background, border and texture, matching the preview's CSS.
  const bgType = style.composition.backgroundRules?.type ?? "solid";
  const paintW = W - 2 * border;
  const paintH = H - 2 * border;
  const defsSvg: string[] = [`<clipPath id="canvas"><rect width="${W}" height="${H}" rx="${radius}"/></clipPath>`];
  const back: string[] = [`<rect width="${W}" height="${H}" fill="${svgColor(palette.background)}"/>`];
  if (bgType === "vignette") {
    // radial-gradient(circle at center, background, black): reaches the farthest corner.
    const r = Math.hypot(paintW / 2, paintH / 2);
    defsSvg.push(
      `<radialGradient id="bg" gradientUnits="userSpaceOnUse" cx="${n(W / 2)}" cy="${n(H / 2)}" r="${n(r)}"><stop offset="0" stop-color="${svgColor(palette.background)}"/><stop offset="1" stop-color="#000000"/></radialGradient>`
    );
    back.push(`<rect width="${W}" height="${H}" fill="url(#bg)"/>`);
  } else if (bgType === "gradient") {
    // linear-gradient(135deg, background, muted) over the padding box.
    const half = (Math.SQRT1_2 * (paintW + paintH)) / 2;
    const d = half * Math.SQRT1_2;
    defsSvg.push(
      `<linearGradient id="bg" gradientUnits="userSpaceOnUse" x1="${n(W / 2 - d)}" y1="${n(H / 2 - d)}" x2="${n(W / 2 + d)}" y2="${n(H / 2 + d)}"><stop offset="0" stop-color="${svgColor(palette.background)}"/><stop offset="1" stop-color="${svgColor(palette.muted)}"/></linearGradient>`
    );
    back.push(`<rect width="${W}" height="${H}" fill="url(#bg)"/>`);
  }
  if (border > 0) {
    const color = style.composition.borderRules!.color;
    back.push(
      `<rect x="${n(border / 2)}" y="${n(border / 2)}" width="${n(W - border)}" height="${n(H - border)}" rx="${n(Math.max(radius - border / 2, 0))}" fill="none" stroke="${svgColor(color)}" stroke-width="${border}"/>`
    );
  }
  if (bgType === "noise") {
    // The preview tiles a 200-unit fractal-noise SVG scaled to the shorter side, at 10% opacity.
    const k = Math.min(paintW, paintH) / 200;
    defsSvg.push(
      `<filter id="noise" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves="3" stitchTiles="stitch"/></filter>`
    );
    back.push(`<g opacity="0.1" transform="translate(${border} ${border}) scale(${n(k)})"><rect width="${n(paintW / k)}" height="${n(paintH / k)}" filter="url(#noise)"/></g>`);
  }

  for (const [id, d] of defs) if (d) defsSvg.push(`<path id="${id}" d="${d}"/>`);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<defs>${defsSvg.join("")}</defs>` +
    `<g clip-path="url(#canvas)">${back.join("")}${layers.join("")}</g></svg>`;
  return { svg, width: W, height: H, lines: { label: labelLines, body: bodyLines, speaker: speakerLines, source: sourceLines } };
}

/** renderDesignSvg, as a PNG of the format's exact size. */
export async function renderDesignPng(config: DesignConfig): Promise<Buffer> {
  const { svg } = await renderDesignSvg(config);
  const { default: sharp } = await import("sharp");
  return sharp(Buffer.from(svg), { density: 72 }).png({ compressionLevel: 9 }).toBuffer();
}
