import { describe, expect, it } from "vitest";
import { buildInterestMap, type InterestMapInput } from "./interest-map-core.ts";

function input(): InterestMapInput {
  const likes = Array.from({ length: 12 }, (_, i) => ({
    id: String(i).padStart(2, "0"),
    title: `Title ${i} ${"x".repeat(50)}`,
    url: `https://example.com/${i}`,
    source: "Example",
    language: (i % 2 ? "fi" : "en") as "fi" | "en",
    vector: i < 6 ? [1, 0, 0] : [0, 1, 0],
  }));
  return {
    likes,
    preferences: [{ id: "p", label: "Preference", vector: [0, 0, 1] }],
    topics: [
      { id: "a", label: "Topic A", vector: [1, 0, 0] },
      { id: "b", label: "Topic B", vector: [0, 1, 0] },
    ],
    threshold: 0.3,
  };
}
describe("buildInterestMap", () => {
  it("returns empty for fewer than five likes", () => {
    const sample = input();
    sample.likes = sample.likes.slice(0, 4);
    expect(buildInterestMap(sample)).toEqual({ points: [], groups: [] });
  });
  it("is deterministic under reordered inputs and groups separated vectors", () => {
    const sample = input();
    const map = buildInterestMap(sample);
    expect(
      buildInterestMap({
        ...sample,
        likes: [...sample.likes].reverse(),
        preferences: [...sample.preferences].reverse(),
        topics: [...sample.topics].reverse(),
      }),
    ).toEqual(map);
    expect(map.groups.map((group) => group.label).sort()).toEqual(["Topic A", "Topic B"]);
    expect(map.groups.map((group) => group.size)).toEqual([6, 6]);
    expect(map.points.find((point) => point.kind === "preference")?.group).toBeNull();
    expect(
      map.points.every((point) => point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1),
    ).toBe(true);
    expect(JSON.stringify(map)).not.toContain("vector");
  });
  it("allows repeated topics, includes close second matches, and falls back to a truncated title", () => {
    const sample = input();
    sample.topics = [
      { id: "shared", label: "Shared", vector: [Math.SQRT1_2, Math.SQRT1_2, 0] },
      { id: "close", label: "Close", vector: [0.7, 0.7, Math.sqrt(0.02)] },
    ];
    const map = buildInterestMap(sample);
    expect(map.groups.map((group) => group.label)).toEqual(["Shared · Close", "Shared · Close"]);
    sample.topics[1] = { id: "far", label: "Far", vector: [0.5, 0.5, Math.SQRT1_2] };
    expect(buildInterestMap(sample).groups.every((group) => group.label === "Shared")).toBe(true);
    sample.threshold = 0.9;
    const fallback = buildInterestMap(sample);
    expect(
      fallback.groups.every((group) => group.label_source === "title" && group.label.length === 40),
    ).toBe(true);
  });
  it("uses one group when no candidate reaches the silhouette floor", () => {
    const sample = input();
    sample.likes = sample.likes.map((like) => ({ ...like, vector: [1, 0, 0] }));
    expect(buildInterestMap(sample).groups).toHaveLength(1);
  });
  it("never has more than five groups or n minus one", () => {
    const sample = input();
    sample.likes = sample.likes.slice(0, 5).map((like, i) => ({
      ...like,
      vector: Array.from({ length: 5 }, (_, j) => Number(i === j)),
    }));
    sample.preferences = [];
    sample.topics = [];
    expect(buildInterestMap(sample).groups.length).toBeLessThanOrEqual(4);
  });
});
