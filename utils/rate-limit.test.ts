import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/utils/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { networkOf, RATE_LIMITS } from "./rate-limit";

describe("networkOf", () => {
  it("keeps IPv4 addresses as they are", () => {
    expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf(" 203.0.113.7 ")).toBe("203.0.113.7");
  });

  it("groups IPv6 addresses by their /64", () => {
    const a = networkOf("2001:db8:abcd:12:1::5");
    expect(a).toBe("2001:db8:abcd:12::/64");
    expect(networkOf("2001:0DB8:abcd:0012:ffff:ffff:ffff:1")).toBe(a);
    expect(networkOf("[2001:db8:abcd:12::9]")).toBe(a);
    expect(networkOf("2001:db8:abcd:12::9%eth0")).toBe(a);
    expect(networkOf("2001:db8:abcd:13::1")).not.toBe(a);
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(networkOf("::1")).toBe("0:0:0:0::/64");
  });

  it("treats IPv4-mapped IPv6 as the IPv4 address", () => {
    expect(networkOf("::ffff:198.51.100.2")).toBe("198.51.100.2");
  });

  it("leaves anything it can't parse unchanged", () => {
    expect(networkOf("unknown")).toBe("unknown");
    expect(networkOf("")).toBe("unknown");
    expect(networkOf("1:2:3")).toBe("1:2:3");
    expect(networkOf("1::2::3")).toBe("1::2::3");
    expect(networkOf("zz::1")).toBe("zz::1");
  });
});

describe("RATE_LIMITS", () => {
  // consume_rate_limit() caps every caller at the table in the newest
  // migration that defines it; a higher value here would silently not apply.
  it("never exceeds the database ceilings", () => {
    const dir = path.resolve(__dirname, "../supabase/migrations");
    const file = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .reverse()
      .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
      .find((sql) => /FUNCTION public\.consume_rate_limit[\s\S]*FROM \(VALUES/.test(sql));
    expect(file).toBeDefined();
    const ceilings = new Map<string, { limit: number; window: number }>();
    for (const m of file!.matchAll(/\('([a-z_]+)',\s*(\d+),\s*(\d+)\)/g)) {
      ceilings.set(m[1], { limit: Number(m[2]), window: Number(m[3]) });
    }
    for (const [action, rule] of Object.entries(RATE_LIMITS)) {
      const ceiling = ceilings.get(action);
      expect(ceiling, `${action} is missing from consume_rate_limit()`).toBeDefined();
      expect(rule.limit, `${action} limit`).toBeLessThanOrEqual(ceiling!.limit);
      expect(rule.window, `${action} window`).toBeGreaterThanOrEqual(ceiling!.window);
    }
  });
});
