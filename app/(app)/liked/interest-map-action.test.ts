import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), build: vi.fn(), catalog: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/interest-map", () => ({ buildInterestMap: mocks.build }));
vi.mock("@/lib/onboarding-catalog", () => ({ onboardingCatalog: mocks.catalog }));

import { loadInterestMap } from "./interest-map-action";

const zero = Array<number>(512).fill(0);
const unit = zero.map((_, i) => Number(i === 0));
const model = "text-embedding-3-small@512";
function item(id: string, extra: Record<string, unknown> = {}) {
  return {
    item_id: id,
    item: {
      id,
      title: id,
      url: "https://example.com",
      language: "en",
      embedding: unit,
      embedding_model: model,
      enrichment_status: "completed",
      summary: "Summary",
      source: { name: "Source" },
      ...extra,
    },
  };
}
function setup(
  options: {
    claims?: boolean;
    rows?: unknown[];
    errorTable?: string;
    means?: unknown[];
    prefs?: unknown[];
  } = {},
) {
  const calls: string[] = [];
  const orders: string[] = [];
  const filters: string[] = [];
  const client = {
    auth: {
      getClaims: vi
        .fn()
        .mockResolvedValue(
          options.claims === false
            ? { data: null, error: null }
            : { data: { claims: { sub: "user-a" } }, error: null },
        ),
    },
    from: vi.fn((table: string) => {
      calls.push(table);
      let start = 0;
      let end = 0;
      const query = {
        select: vi.fn(() => query),
        eq: vi.fn((key: string, value: string) => {
          filters.push(`${table}:${key}:${value}`);
          return table === "embedding_language_means" ? Promise.resolve(result()) : query;
        }),
        order: vi.fn((key: string) => {
          orders.push(key);
          return query;
        }),
        range: vi.fn((a: number, b: number) => {
          start = a;
          end = b;
          return Promise.resolve(result());
        }),
      };
      function result() {
        if (options.errorTable === table) return { data: null, error: { status: 500 } };
        const rows =
          table === "embedding_language_means"
            ? (options.means ?? [
                { language: "en", mean: zero },
                { language: "fi", mean: zero },
              ])
            : table === "feedback"
              ? (options.rows ?? Array.from({ length: 5 }, (_, i) => item(String(i))))
              : (options.prefs ?? []);
        return {
          data: table === "embedding_language_means" ? rows : rows.slice(start, end + 1),
          error: null,
        };
      }
      return query;
    }),
  };
  mocks.createClient.mockResolvedValue(client);
  return { calls, orders, filters };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.build.mockReturnValue({ points: [], groups: [] });
  mocks.catalog.mockReturnValue({ topics: [] });
});
describe("loadInterestMap", () => {
  it("rejects missing claims before reading", async () => {
    const { calls } = setup({ claims: false });
    expect(await loadInterestMap()).toEqual({ status: "error" });
    expect(calls).toEqual([]);
  });
  it("pages feedback, filters eligibility, and uses the first 200 eligible likes", async () => {
    const rows = [
      item("old", { embedding_model: "old" }),
      item("incomplete", { enrichment_status: "pending" }),
      item("blank", { summary: " " }),
      item("missing-mean", { language: "fi" }),
      ...Array.from({ length: 510 }, (_, i) => item(String(i))),
    ];
    const { calls, orders, filters } = setup({ rows, means: [{ language: "en", mean: zero }] });
    expect((await loadInterestMap()).status).toBe("ok");
    expect(mocks.build.mock.calls[0]?.[0].likes.map((like: { id: string }) => like.id)).toEqual(
      Array.from({ length: 200 }, (_, i) => String(i)),
    );
    expect(calls).toEqual(["embedding_language_means", "feedback", "feed_preferences"]);
    expect(orders.slice(0, 2)).toEqual(["updated_at", "item_id"]);
    expect(filters).toContain("feedback:user_id:user-a");
    expect(filters).toContain("feed_preferences:direction:more");
  });
  it("paginates past ineligible feedback", async () => {
    const rows = [
      ...Array.from({ length: 500 }, (_, i) => item(`bad${i}`, { summary: null })),
      ...Array.from({ length: 5 }, (_, i) => item(String(i))),
    ];
    const { calls } = setup({ rows });
    expect((await loadInterestMap()).status).toBe("ok");
    expect(calls.filter((name) => name === "feedback")).toHaveLength(2);
  });
  it("returns the empty state and generic errors", async () => {
    setup({ rows: [item("1")] });
    expect(await loadInterestMap()).toEqual({ status: "not_enough_likes" });
    setup({ errorTable: "feedback" });
    expect(await loadInterestMap()).toEqual({ status: "error" });
  });
  it("passes centered more preferences without vectors in the result", async () => {
    setup({
      prefs: [
        {
          id: "p",
          label: "Preference",
          embedding_fi: unit,
          embedding_en: unit,
          embedding_model: model,
        },
      ],
    });
    await loadInterestMap();
    expect(mocks.build.mock.calls[0]?.[0].preferences).toEqual([
      { id: "p", label: "Preference", vector: unit },
    ]);
  });
});
