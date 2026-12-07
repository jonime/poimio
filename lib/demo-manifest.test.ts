import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type FillerCandidate,
  parseDemoManifest,
  REQUIRED_HERO_ROLES,
  selectFiller,
} from "./demo-manifest.ts";

const manifestText = readFileSync("docs/course/final-video/manifest.json", "utf8");

describe("demo manifest", () => {
  it("parses and covers every role the script needs", () => {
    const manifest = parseDemoManifest(manifestText);
    for (const role of REQUIRED_HERO_ROLES) {
      expect(manifest.heroes.some((hero) => hero.role === role)).toBe(true);
    }
  });

  it("rejects a manifest that lacks a required role", () => {
    const manifest = JSON.parse(manifestText);
    manifest.heroes = manifest.heroes.filter(
      (hero: { role: string }) => hero.role !== "seen-video",
    );
    expect(() => parseDemoManifest(JSON.stringify(manifest))).toThrow("seen-video");
  });
});

describe("selectFiller", () => {
  const candidate = (id: string, source: string, day: number, title = "News"): FillerCandidate => ({
    id,
    source,
    title,
    publishedAt: `2026-12-0${day}T00:00:00Z`,
  });

  it("alternates sources newest first and skips excluded and sensitive items", () => {
    const ids = selectFiller(
      [
        candidate("a1", "A", 5),
        candidate("a2", "A", 4),
        candidate("b1", "B", 3),
        candidate("b2", "B", 2, "Famous actor dies at 90"),
        candidate("c1", "C", 1),
      ],
      new Set(["c1"]),
      3,
    );
    expect(ids).toEqual(["a1", "b1", "a2"]);
  });
});
