import { beforeEach, describe, expect, it, vi } from "vitest";
import { logFeedServed } from "./feed-served";
import type { FeedItem } from "./feed-ui";
import { requireDefined } from "./required";
import type { createClient } from "./supabase/server";

const { after, createSupabaseClient, from, upsert, getSession } = vi.hoisted(() => ({
  after: vi.fn(),
  createSupabaseClient: vi.fn(),
  from: vi.fn(),
  upsert: vi.fn(),
  getSession: vi.fn(),
}));
vi.mock("next/server", () => ({ after }));
vi.mock("@supabase/supabase-js", () => ({ createClient: createSupabaseClient }));

const supabase = { auth: { getSession } } as unknown as Awaited<ReturnType<typeof createClient>>;
const item = (id: string, duplicateOf: string | null, reason: FeedItem["reason"] = "recent") =>
  ({ id, duplicate_of: duplicateOf, reason }) as FeedItem;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:55321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  getSession.mockResolvedValue({
    data: { session: { access_token: "captured-token" } },
    error: null,
  });
  createSupabaseClient.mockReturnValue({ from });
  from.mockReturnValue({ upsert });
  upsert.mockResolvedValue({ error: null });
});

describe("served feed logging", () => {
  it("logs cards and members with one page ID, timestamp, and the original reasons", async () => {
    const items = [
      item("a", null),
      item("b", "a", "similar"),
      item("c", null),
      item("d", null),
      item("e", null, "exploring"),
    ];
    await logFeedServed(supabase, items, 0);
    expect(after).toHaveBeenCalledOnce();
    getSession.mockResolvedValue({ data: { session: { access_token: "changed-token" } } });
    await requireDefined(after.mock.calls[0], "callback")[0]();
    expect(getSession).toHaveBeenCalledOnce();
    expect(createSupabaseClient).toHaveBeenCalledExactlyOnceWith(
      "http://localhost:55321",
      "anon-key",
      {
        global: { headers: { Authorization: "Bearer captured-token" } },
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      },
    );
    expect(from).toHaveBeenCalledExactlyOnceWith("feed_served");
    const [rows, options] = requireDefined(upsert.mock.calls[0], "insert");
    expect(
      rows.map(({ item_id, representative_id, card_position, reason }: Record<string, unknown>) => [
        item_id,
        representative_id,
        card_position,
        reason,
      ]),
    ).toEqual([
      ["a", "a", 1, "recent"],
      ["b", "a", 1, "similar"],
      ["c", "c", 2, "recent"],
      ["d", "d", 3, "recent"],
      ["e", "e", 4, "exploring"],
    ]);
    expect(new Set(rows.map((row: { page_id: string }) => row.page_id)).size).toBe(1);
    expect(rows[0].page_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Set(rows.map((row: { served_at: string }) => row.served_at)).size).toBe(1);
    expect(options).toEqual({ onConflict: "user_id,page_id,item_id", ignoreDuplicates: true });
    await requireDefined(after.mock.calls[0], "callback")[0]();
    expect(upsert.mock.calls[1]).toEqual(upsert.mock.calls[0]);
  });

  it("continues after previously loaded cards and assigns a new page ID", async () => {
    await logFeedServed(supabase, [item("a", null)], 0);
    await logFeedServed(supabase, [item("b", null), item("c", "b")], 12);
    await requireDefined(after.mock.calls[0], "first callback")[0]();
    await requireDefined(after.mock.calls[1], "second callback")[0]();
    const first = requireDefined(upsert.mock.calls[0], "first insert")[0];
    const second = requireDefined(upsert.mock.calls[1], "second insert")[0];
    expect(second.map((row: { card_position: number }) => row.card_position)).toEqual([13, 13]);
    expect(second[0].page_id).not.toBe(first[0].page_id);
  });

  it("skips empty pages and token failures", async () => {
    await logFeedServed(supabase, [], 0);
    expect(getSession).not.toHaveBeenCalled();
    getSession.mockRejectedValueOnce(new Error("expired"));
    await expect(logFeedServed(supabase, [item("a", null)], 0)).resolves.toBeUndefined();
    getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    await logFeedServed(supabase, [item("a", null)], 0);
    expect(after).not.toHaveBeenCalled();
  });

  it("ignores scheduling and insert failures", async () => {
    after.mockImplementationOnce(() => {
      throw new Error("cannot schedule");
    });
    await expect(logFeedServed(supabase, [item("a", null)], 0)).resolves.toBeUndefined();
    await logFeedServed(supabase, [item("a", null)], 0);
    upsert.mockRejectedValueOnce(new Error("insert failed"));
    await expect(requireDefined(after.mock.calls[1], "callback")[0]()).resolves.toBeUndefined();
  });
});
