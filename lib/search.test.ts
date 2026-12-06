import { afterEach, describe, expect, it, vi } from "vitest";
import { EMBEDDING_DIMENSIONS } from "./embeddings.ts";
import {
  SEARCH_LIMIT_MESSAGE,
  SEARCH_UNAVAILABLE_MESSAGE,
  type SearchItem,
  type SearchUserClient,
  searchItemsForUser,
} from "./search.ts";

function vector(value = 0.25): number[] {
  return Array.from({ length: EMBEDDING_DIMENSIONS }, () => value);
}

function createMockUserClient(options?: {
  userId?: string | null;
  reserveResult?: { data: boolean | null; error: { message: string; code?: string } | null };
  searchResult?: { data: SearchItem[] | null; error: { message: string; code?: string } | null };
  initialUsageCount?: number | null;
  onEvent?: (name: string) => void;
}) {
  let usageCount: number | null =
    options?.initialUsageCount === undefined ? 0 : options.initialUsageCount;
  const rpcCalls: Array<{ fn: string; args: unknown }> = [];

  const client: SearchUserClient = {
    auth: {
      getClaims: async () => ({
        data: options?.userId === null ? null : { claims: { sub: options?.userId ?? "user-1" } },
        error: null,
      }),
    },
    rpc: (async (fn: string, args: unknown) => {
      rpcCalls.push({ fn, args });
      options?.onEvent?.(`rpc:${fn}`);
      if (fn === "reserve_llm_call") {
        const res = options?.reserveResult ?? { data: true, error: null };
        if (res.data === true && usageCount !== null) usageCount += 1;
        return res;
      }
      return options?.searchResult ?? { data: [], error: null };
    }) as SearchUserClient["rpc"],
    from: () => ({
      select: () => {
        const filter = Object.assign(Promise.resolve({ count: usageCount, error: null }), {
          eq: () => filter,
          gte: () => filter,
        });
        return filter;
      },
    }),
  };

  return { client, rpcCalls };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("searchItemsForUser", () => {
  it("rejects unauthenticated or invalid queries without reserving or fetching", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const unauth = createMockUserClient({ userId: null });
    const res1 = await searchItemsForUser({
      query: "sähköautot",
      userClient: unauth.client,
      apiKey: "key",
      fetchImpl: fetchMock,
    });
    expect(res1.status).toBe("unauthenticated");
    expect(unauth.rpcCalls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    const short = createMockUserClient();
    const res2 = await searchItemsForUser({
      query: " a ",
      userClient: short.client,
      apiKey: "key",
      fetchImpl: fetchMock,
    });
    expect(res2.status).toBe("invalid_input");
    expect(res2.remaining).toBe(30);
    expect(short.rpcCalls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    const long = createMockUserClient();
    const res3 = await searchItemsForUser({
      query: "x".repeat(201),
      userClient: long.client,
      apiKey: "key",
      fetchImpl: fetchMock,
    });
    expect(res3.status).toBe("invalid_input");
    expect(long.rpcCalls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reserves before fetching, handles limit_reached and unavailable without fetching", async () => {
    const events: string[] = [];
    const fetchOk: typeof fetch = async () => {
      events.push("fetch");
      return new Response(JSON.stringify({ data: [{ index: 0, embedding: vector(0.5) }] }), {
        status: 200,
      });
    };

    const okClient = createMockUserClient({ onEvent: (e) => events.push(e) });
    const okRes = await searchItemsForUser({
      query: "sähköautot",
      userClient: okClient.client,
      apiKey: "key",
      fetchImpl: fetchOk,
    });
    expect(okRes.status).toBe("ok");
    expect(events).toEqual(["rpc:reserve_llm_call", "fetch", "rpc:search_items"]);
    expect(okClient.rpcCalls[1]).toEqual({
      fn: "search_items",
      args: { p_query: `[${vector(0.5).join(",")}]`, p_limit: 20 },
    });

    const fetchMock = vi.fn<typeof fetch>();
    const limited = createMockUserClient({ reserveResult: { data: false, error: null } });
    const limitedRes = await searchItemsForUser({
      query: "sähköautot",
      userClient: limited.client,
      apiKey: "key",
      fetchImpl: fetchMock,
    });
    expect(limitedRes.status).toBe("limit_reached");
    expect(limitedRes.message).toBe(SEARCH_LIMIT_MESSAGE);
    expect(fetchMock).not.toHaveBeenCalled();

    const nullReserve = createMockUserClient({ reserveResult: { data: null, error: null } });
    const nullRes = await searchItemsForUser({
      query: "sähköautot",
      userClient: nullReserve.client,
      apiKey: "key",
      fetchImpl: fetchMock,
    });
    expect(nullRes.status).toBe("unavailable");
    expect(nullRes.message).toBe(SEARCH_UNAVAILABLE_MESSAGE);
    expect(fetchMock).not.toHaveBeenCalled();

    const errReserve = createMockUserClient({
      reserveResult: { data: null, error: { message: "db down", code: "57014" } },
    });
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const errRes = await searchItemsForUser({
      query: "sähköautot",
      userClient: errReserve.client,
      apiKey: "key",
      fetchImpl: fetchMock,
    });
    expect(errRes.status).toBe("unavailable");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(errSpy).toHaveBeenCalledWith("search request failed", "57014");
  });

  it("fails on oversized embedding response and counts failed RPC after reservation without logging query", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const oversizedFetch: typeof fetch = async () =>
      new Response("x".repeat(1_000_005), {
        status: 200,
        headers: { "content-length": "1000005" },
      });
    const c1 = createMockUserClient({ initialUsageCount: 5 });
    const r1 = await searchItemsForUser({
      query: "secret-marker-query",
      userClient: c1.client,
      apiKey: "key",
      fetchImpl: oversizedFetch,
    });
    expect(r1.status).toBe("unavailable");
    expect(r1.remaining).toBe(24);
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain("secret-marker-query");

    const okFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ data: [{ index: 0, embedding: vector(0.1) }] }), {
        status: 200,
      });
    const c2 = createMockUserClient({
      initialUsageCount: 10,
      searchResult: { data: null, error: { message: "raw rpc failure", code: "XX000" } },
    });
    const r2 = await searchItemsForUser({
      query: "another-secret-query",
      userClient: c2.client,
      apiKey: "key",
      fetchImpl: okFetch,
    });
    expect(r2.status).toBe("unavailable");
    expect(r2.remaining).toBe(19);
    expect(errSpy).toHaveBeenCalledWith("search request failed", "XX000");
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain("another-secret-query");
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain("raw rpc failure");
  });
});
