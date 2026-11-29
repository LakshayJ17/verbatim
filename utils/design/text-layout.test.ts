import { describe, it, expect } from "vitest";
import { clampLines, wrapText } from "./text-layout";

/** Every character 10 wide, so a line's width is its length times ten. */
const mono = (s: string) => s.length * 10;

describe("wrapText", () => {
  it("fills lines and breaks at spaces", () => {
    expect(wrapText("aaa bbb ccc", 70, mono)).toEqual(["aaa bbb", "ccc"]);
    expect(wrapText("  aaa \n\t bbb  ", 200, mono)).toEqual(["aaa bbb"]);
    expect(wrapText("   ", 100, mono)).toEqual([]);
  });

  it("breaks a word too long for the line between letters", () => {
    expect(wrapText("abcdefghij xy", 40, mono)).toEqual(["abcd", "efgh", "ij", "xy"]);
  });

  it("balances short text into even lines", () => {
    // Filled: "aa bb cc dd" / "ee". Balanced: two lines of similar length.
    expect(wrapText("aa bb cc dd ee", 110, mono)).toEqual(["aa bb cc dd", "ee"]);
    expect(wrapText("aa bb cc dd ee", 110, mono, "balance")).toEqual(["aa bb cc", "dd ee"]);
  });

  it("stops balancing past six lines, as Chrome does", () => {
    const text = Array.from({ length: 15 }, () => "aa").join(" ");
    expect(wrapText(text, 80, mono, "balance")).toEqual(wrapText(text, 80, mono));
  });

  it("moves a word down to keep a lone word off the last line in pretty mode", () => {
    expect(wrapText("aaaaaaaaaa bbb cccc", 140, mono)).toEqual(["aaaaaaaaaa bbb", "cccc"]);
    expect(wrapText("aaaaaaaaaa bbb cccc", 140, mono, "pretty")).toEqual(["aaaaaaaaaa", "bbb cccc"]);
  });

  it("keeps the lone word when moving words down would leave a bigger gap", () => {
    // Fixing it would leave "dddd eeee" a third short, which Chrome also avoids.
    expect(wrapText("aaaa bbbb cccc dddd eeee ffff g", 140, mono, "pretty")).toEqual(["aaaa bbbb cccc", "dddd eeee ffff", "g"]);
  });

  it("never loses or reorders words", () => {
    const text = "one two three four five six seven eight nine ten eleven twelve";
    for (const mode of ["normal", "balance", "pretty"] as const) {
      for (const width of [60, 90, 130, 250]) {
        expect(wrapText(text, width, mono, mode).join(" ")).toBe(text);
      }
    }
  });
});

describe("clampLines", () => {
  it("keeps short text as is", () => {
    expect(clampLines(["a", "b"], 2, 100, mono)).toEqual(["a", "b"]);
  });

  it("ends the last kept line with an ellipsis that fits", () => {
    expect(clampLines(["aaaa", "bbbbbbbbbb", "cc"], 2, 100, mono)).toEqual(["aaaa", "bbbbbbbbb\u2026"]);
    expect(clampLines(["aaaa", "bb", "cc"], 2, 100, mono)).toEqual(["aaaa", "bb\u2026"]);
  });
});
