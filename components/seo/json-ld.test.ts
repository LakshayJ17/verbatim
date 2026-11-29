import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/utils/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { postJsonLd, profilePageJsonLd, serializeJsonLd, siteJsonLd } from "./json-ld";
import { FAQS, MAX_VIDEO_HOURS, VIDEOS_PER_DAY } from "./site-facts";
import { RATE_LIMITS } from "@/utils/rate-limit";

type Node = Record<string, unknown>;

describe("site structured data", () => {
  const graph = (siteJsonLd()["@graph"] as Node[]).reduce<Record<string, Node>>((m, n) => ({ ...m, [n["@type"] as string]: n }), {});

  it("describes the organisation, site, app and questions", () => {
    expect(Object.keys(graph).sort()).toEqual(["FAQPage", "Organization", "WebApplication", "WebSite"]);
    expect(graph.WebApplication.isAccessibleForFree).toBe(true);
    expect(graph.WebApplication.offers).toEqual({ "@type": "Offer", price: "0", priceCurrency: "USD" });
  });

  it("answers exactly the questions shown on the page", () => {
    const questions = (graph.FAQPage.mainEntity as Node[]).map((q) => q.name);
    expect(questions).toEqual(FAQS.map((f) => f.question));
  });
});

describe("site facts stay true to the product", () => {
  it("quotes the real daily video limit", () => {
    expect(VIDEOS_PER_DAY).toBe(RATE_LIMITS.source_create.limit);
  });

  it("quotes the real video length limit", () => {
    const preflight = readFileSync("app/actions/preflight.ts", "utf8");
    const seconds = Number(preflight.match(/MAX_CONTENT_DURATION_SECONDS \|\| "(\d+)"/)?.[1]);
    expect(MAX_VIDEO_HOURS * 3600).toBe(seconds);
  });
});

describe("page structured data", () => {
  it("can't be broken out of by user text", () => {
    const json = serializeJsonLd(postJsonLd({ url: "/discover/x", kind: "quote", text: "</script><script>alert(1)</script>" }));
    expect(json).not.toContain("<");
    expect(JSON.parse(json).text).toBe("</script><script>alert(1)</script>");
  });

  it("marks a quote with its speaker and video, and leaves out what it doesn't know", () => {
    const quote = postJsonLd({
      url: "/discover/1",
      kind: "quote",
      text: "Words.",
      speaker: "A Speaker",
      verified: true,
      source: { title: "A talk", url: "https://www.youtube.com/watch?v=x" },
    });
    expect(quote["@type"]).toBe("Quotation");
    expect(quote.spokenByCharacter).toEqual({ "@type": "Person", name: "A Speaker" });
    expect(quote.isBasedOn).toEqual({ "@type": "VideoObject", name: "A talk", url: "https://www.youtube.com/watch?v=x" });
    expect(quote).not.toHaveProperty("image");
    expect(quote).not.toHaveProperty("creator");

    const idea = postJsonLd({ url: "/discover/2", kind: "insight", text: "An idea." });
    expect(idea["@type"]).toBe("CreativeWork");
    expect(idea).not.toHaveProperty("spokenByCharacter");
    expect(idea).not.toHaveProperty("isBasedOn");
  });

  it("describes a profile as a person", () => {
    const page = profilePageJsonLd({ url: "/profile/sam", name: "Sam", username: "sam" });
    expect(page["@type"]).toBe("ProfilePage");
    expect(page.mainEntity).toMatchObject({ "@type": "Person", name: "Sam", alternateName: "@sam" });
  });
});
