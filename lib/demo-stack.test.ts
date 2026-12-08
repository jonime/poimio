import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEMO_NEWEST_ITEM_AGE_MS,
  demoConfig,
  demoDateOffsetMs,
  requireDemoSupabaseUrl,
} from "./demo-stack.ts";

describe("demo stack", () => {
  it("shifts every active port and the project id without touching the dev ports", () => {
    const config = demoConfig(readFileSync("supabase/config.toml", "utf8"));
    expect(config).toContain('project_id = "poimio-demo"');
    expect(config).toMatch(/^port = 55421$/mu);
    expect(config).toMatch(/^shadow_port = 55420$/mu);
    expect(config).not.toMatch(/^port = 54321$/mu);
  });

  it("refuses the dev stack and production URLs", () => {
    expect(requireDemoSupabaseUrl("http://127.0.0.1:55421").port).toBe("55421");
    expect(() => requireDemoSupabaseUrl("http://127.0.0.1:54321")).toThrow();
    expect(() => requireDemoSupabaseUrl("https://abc.supabase.co")).toThrow();
  });

  it("makes the newest item exactly the configured age old", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    const newest = Date.parse("2026-12-06T10:00:00Z");
    expect(newest + demoDateOffsetMs(newest, now)).toBe(now - DEMO_NEWEST_ITEM_AGE_MS);
  });
});
