/**
 * Line breaking for server-drawn designs, written to match how the design's
 * CSS wraps text in the browser preview (components/creator/renderer.tsx):
 * spaces are break points, a word too long for the line breaks between
 * letters (overflow-wrap: break-word), and short text gets balanced lines
 * (text-wrap: balance).
 *
 * Pure: widths come from the `measure` function the caller passes in.
 */

/** Width of a run of text that contains no line break. */
export type Measure = (text: string) => number;

/**
 * "balance": every line about the same length (text-wrap: balance).
 * "pretty": fill each line, but avoid one word alone on the last line (text-wrap: pretty).
 * "normal": fill each line.
 */
export type WrapMode = "balance" | "pretty" | "normal";

interface Token {
  text: string;
  /** False for the second and later pieces of a word split across lines. */
  spaceBefore: boolean;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (s) => s.segment);
}

function joinTokens(tokens: Token[]): string {
  return tokens.map((t, i) => (i > 0 && t.spaceBefore ? " " : "") + t.text).join("");
}

/** Words of `text`, with any word wider than `maxWidth` split into pieces that fit. */
function tokenize(text: string, maxWidth: number, measure: Measure): Token[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const tokens: Token[] = [];
  for (const word of words) {
    if (measure(word) <= maxWidth) {
      tokens.push({ text: word, spaceBefore: true });
      continue;
    }
    let piece = "";
    let first = true;
    for (const g of graphemes(word)) {
      if (piece && measure(piece + g) > maxWidth) {
        tokens.push({ text: piece, spaceBefore: first });
        first = false;
        piece = "";
      }
      piece += g;
    }
    if (piece) tokens.push({ text: piece, spaceBefore: first });
  }
  return tokens;
}

/** Fills each line as far as it goes. Returns the tokens of each line. */
function greedy(tokens: Token[], maxWidth: number, measure: Measure): Token[][] {
  const lines: Token[][] = [];
  let line: Token[] = [];
  for (const token of tokens) {
    if (line.length && measure(joinTokens([...line, token])) > maxWidth) {
      lines.push(line);
      line = [];
    }
    line.push(token);
  }
  if (line.length) lines.push(line);
  return lines;
}

/**
 * Puts `tokens` on exactly `count` lines no wider than `maxWidth`, with the
 * least total of squared gaps at the line ends. With `lastFree` the last
 * line's gap doesn't count, and a single word alone on it costs
 * `orphanPenalty` (Infinity: not allowed). Returns null when no such
 * breaking exists.
 */
function evenLines(tokens: Token[], count: number, maxWidth: number, measure: Measure, lastFree = false, orphanPenalty = Infinity): Token[][] | null {
  const n = tokens.length;
  // cost[k][i]: least cost of putting the first i tokens on k lines; from[k][i]: where line k starts.
  const cost = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const from = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(-1));
  cost[0][0] = 0;
  for (let k = 1; k <= count; k++) {
    const last = k === count;
    for (let i = k; i <= n; i++) {
      if (last && i !== n) continue;
      for (let j = i - 1; j >= k - 1; j--) {
        if (cost[k - 1][j] === Infinity) continue;
        const width = measure(joinTokens(tokens.slice(j, i)));
        // Longer lines (smaller j) only get wider.
        if (width > maxWidth && i - j > 1) break;
        const orphan = last && lastFree && i - j === 1 && n > 1;
        if (orphan && orphanPenalty === Infinity) continue;
        const total = cost[k - 1][j] + (last && lastFree ? (orphan ? orphanPenalty : 0) : (maxWidth - width) ** 2);
        if (total < cost[k][i]) {
          cost[k][i] = total;
          from[k][i] = j;
        }
      }
    }
  }
  if (cost[count][n] === Infinity) return null;
  const out: Token[][] = [];
  for (let k = count, i = n; k > 0; k--) {
    const j = from[k][i];
    out.unshift(tokens.slice(j, i));
    i = j;
  }
  return out;
}

/**
 * Chrome's text-wrap: balance, as measured against it: up to six lines get
 * the same number of lines as filling each line would, broken as evenly as
 * possible, the last line included. Longer text is not balanced.
 */
const BALANCE_LINE_LIMIT = 6;

function balanced(tokens: Token[], maxWidth: number, measure: Measure): Token[][] {
  const lines = greedy(tokens, maxWidth, measure);
  if (lines.length < 2 || lines.length > BALANCE_LINE_LIMIT) return lines;
  return evenLines(tokens, lines.length, maxWidth, measure) ?? lines;
}

/**
 * Chrome's text-wrap: pretty, as measured against it: fill each line, and
 * when that leaves one word alone on the last line, rebreak the last four
 * lines as evenly as possible (the last line's length aside). Keeping the
 * lone word costs as much as a line about a third short, so it stays only
 * when moving words down would leave a worse gap.
 */
const PRETTY_TAIL_LINES = 4;
const LONE_WORD_COST = 0.1;

function pretty(tokens: Token[], maxWidth: number, measure: Measure): Token[][] {
  const lines = greedy(tokens, maxWidth, measure);
  if (lines.length < 2 || lines[lines.length - 1].length > 1) return lines;
  const keep = Math.max(0, lines.length - PRETTY_TAIL_LINES);
  const tail = lines.slice(keep).flat();
  const rebroken = evenLines(tail, lines.length - keep, maxWidth, measure, true, LONE_WORD_COST * maxWidth ** 2);
  return rebroken ? [...lines.slice(0, keep), ...rebroken] : lines;
}

/**
 * Breaks `text` into lines no wider than `maxWidth` (a single piece of a
 * word can't be split further, so it may still be wider). Repeated spaces
 * collapse, as in CSS.
 */
export function wrapText(text: string, maxWidth: number, measure: Measure, mode: WrapMode = "normal"): string[] {
  const cache = new Map<string, number>();
  const cached: Measure = (s) => {
    let w = cache.get(s);
    if (w === undefined) {
      w = measure(s);
      cache.set(s, w);
    }
    return w;
  };
  const tokens = tokenize(text, maxWidth, cached);
  if (!tokens.length) return [];

  const lines = mode === "balance" ? balanced(tokens, maxWidth, cached) : mode === "pretty" ? pretty(tokens, maxWidth, cached) : greedy(tokens, maxWidth, cached);
  return lines.map(joinTokens);
}

/**
 * Keeps the first `maxLines` lines. When text was cut, the last kept line
 * ends in an ellipsis, shortened until it fits (-webkit-line-clamp).
 */
export function clampLines(lines: string[], maxLines: number, maxWidth: number, measure: Measure): string[] {
  if (lines.length <= maxLines) return lines;
  const ELLIPSIS = "\u2026";
  const kept = lines.slice(0, maxLines);
  const parts = graphemes(kept[maxLines - 1]);
  while (parts.length && measure(parts.join("").trimEnd() + ELLIPSIS) > maxWidth) parts.pop();
  kept[maxLines - 1] = parts.join("").trimEnd() + ELLIPSIS;
  return kept;
}
