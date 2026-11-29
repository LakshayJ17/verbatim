import { describe, it, expect } from "vitest";
import {
  buildGraphicPath,
  ownedPathFromPublicUrl,
  parseFormatParam,
  parseStyleParam,
  publicPostBlockReason,
  selectBestQuotes,
  staleUploads,
  NEEDS_REVIEW_MESSAGE,
} from "./sharing";

const USER = "6f1c2b9e-3a4d-4e5f-8a7b-1c2d3e4f5a6b";
const OTHER = "0a1b2c3d-4e5f-4a6b-9c8d-7e6f5a4b3c2d";
const DESIGN = "11111111-2222-4333-8444-555555555555";
const NONCE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("graphic paths", () => {
  it("builds paths inside the user's own folder", () => {
    expect(buildGraphicPath(USER, DESIGN, NONCE)).toBe(`posts/${USER}/${DESIGN}-${NONCE}.png`);
  });

  it("only extracts storage paths inside the user's own folder", () => {
    const base = "https://abc.supabase.co/storage/v1/object/public/public_graphics/";
    const path = buildGraphicPath(USER, DESIGN, NONCE);
    expect(ownedPathFromPublicUrl(base + path, USER)).toBe(path);
    expect(ownedPathFromPublicUrl(`${base}${path}?v=1`, USER)).toBe(path);
    expect(ownedPathFromPublicUrl(base + path, OTHER)).toBeNull();
    expect(ownedPathFromPublicUrl(`${base}posts/${USER}/../${OTHER}/x.png`, USER)).toBeNull();
    expect(ownedPathFromPublicUrl(`${base}posts/${USER}/a/b.png`, USER)).toBeNull();
    expect(ownedPathFromPublicUrl("https://evil.example/x.png", USER)).toBeNull();
    expect(ownedPathFromPublicUrl(null, USER)).toBeNull();
  });
});

describe("search params", () => {
  it("honours only known style and format ids", () => {
    expect(parseStyleParam("cinematic")).toBe("cinematic");
    expect(parseStyleParam("toString")).toBeNull();
    expect(parseStyleParam(["minimal"])).toBeNull();
    expect(parseFormatParam("story")).toBe("story");
    expect(parseFormatParam("__proto__")).toBeNull();
    expect(parseFormatParam(undefined)).toBeNull();
  });
});

describe("publish rule", () => {
  it("allows only verified quotes publicly", () => {
    expect(publicPostBlockReason("verified")).toBeNull();
    expect(publicPostBlockReason("needs_review")).toBe(NEEDS_REVIEW_MESSAGE);
    expect(publicPostBlockReason("rejected")).not.toBeNull();
    expect(publicPostBlockReason("source_derived")).not.toBeNull();
    expect(publicPostBlockReason(null)).not.toBeNull();
  });
});

describe("selectBestQuotes", () => {
  it("orders verified, then needs review, then unchecked, by confidence, never rejected, capped", () => {
    const quotes = [
      { id: "a", verification_status: "needs_review" as const, confidence: 0.99 },
      { id: "b", verification_status: "verified" as const, confidence: 0.5 },
      { id: "c", verification_status: "rejected" as const, confidence: 1 },
      { id: "d", verification_status: "verified" as const, confidence: "0.9" },
      { id: "e", verification_status: "source_derived" as const, confidence: null },
      { id: "f", verification_status: "verified" as const },
    ];
    expect(selectBestQuotes(quotes).map((q) => q.id)).toEqual(["d", "b", "f", "a", "e"]);
    expect(selectBestQuotes(quotes, 2).map((q) => q.id)).toEqual(["d", "b"]);
    expect(selectBestQuotes(null)).toEqual([]);
  });

  it("caps at six by default", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: String(i), verification_status: "verified" as const }));
    expect(selectBestQuotes(many)).toHaveLength(6);
  });
});

describe("staleUploads", () => {
  const uid = "00000000-0000-4000-8000-000000000001";
  const now = Date.parse("2026-11-29T12:00:00Z");
  const old = "2026-11-29T11:00:00Z";
  const fresh = "2026-11-29T11:55:00Z";
  const grace = 15 * 60_000;

  it("returns old files no design points at", () => {
    const files = [
      { id: "1", name: "d1-a.png", created_at: old },
      { id: "2", name: "d2-b.png", created_at: old },
      { id: "3", name: "d3-c.png", created_at: fresh },
    ];
    expect(staleUploads(files, [`posts/${uid}/d2-b.png`], uid, now, grace)).toEqual([`posts/${uid}/d1-a.png`]);
  });

  it("keeps folders, files without a time and anything for a bad user id", () => {
    const files = [
      { id: null, name: "sub", created_at: old },
      { id: "4", name: "x.png", created_at: null },
      { id: "5", name: "y.png", created_at: "not a date" },
    ];
    expect(staleUploads(files, [], uid, now, grace)).toEqual([]);
    expect(staleUploads([{ id: "1", name: "a.png", created_at: old }], [], "../etc", now, grace)).toEqual([]);
  });
});

