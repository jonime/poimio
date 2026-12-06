import { describe, expect, it } from "vitest";
import { readPages } from "./source-discovery-scan.ts";

describe("source discovery database pagination", () => {
  it("reads every row beyond the PostgREST 1,000-row page limit", async () => {
    const calls: Array<[number, number]> = [];
    const rows = await readPages(async (from, to) => {
      calls.push([from, to]);
      return {
        data: Array.from({ length: Math.min(1_001 - from, to - from + 1) }, (_, index) => ({
          id: from + index,
        })),
        error: null,
      };
    }, "fixture rows");

    expect(rows).toHaveLength(1_001);
    expect(rows[0]?.id).toBe(0);
    expect(rows[1_000]?.id).toBe(1_000);
    expect(calls).toEqual([
      [0, 999],
      [1_000, 1_999],
    ]);
  });
});

describe("web feed evaluation", () => {
  it("stores the origin and reason for a failed web feed", async () => {
    const { evaluateDiscoveryFeeds } = await import("./source-discovery-scan.ts");
    const saved: unknown[] = [];
    const query = () => {
      const chain: Record<string, unknown> = {};
      for (const method of ["select", "eq", "in", "order", "range", "not", "gte", "lte"])
        chain[method] = () => chain;
      chain.insert = async (value: unknown) => {
        saved.push(value);
        return { error: null };
      };
      // biome-ignore lint/suspicious/noThenProperty: PostgREST query builders are thenable.
      chain.then = (resolve: (value: unknown) => void) => resolve({ data: [], error: null });
      return chain;
    };
    const client = { from: () => query(), rpc: async () => ({ data: [], error: null }) };
    const result = await evaluateDiscoveryFeeds(
      client as never,
      [
        {
          feedUrl: "https://example.com/feed",
          name: "Example",
          siteUrl: "https://example.com",
          language: "en",
          kind: "rss",
          origin: "web_search",
          llmReason: "Relevant",
        },
      ],
      "key",
      "admin",
      { fetchBatch: async () => [{ status: "error", error: "failed" }] },
    );
    expect(result).toMatchObject({ processed: 1, failed: 1 });
    expect(saved).toEqual([
      expect.objectContaining({
        origin: "web_search",
        source_id: null,
        llm_reason: "Relevant",
        failure: "fetch_failed",
      }),
    ]);
  });
});
