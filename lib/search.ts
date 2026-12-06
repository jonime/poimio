import { embedPreferenceDescriptions } from "./evaluation-preferences.ts";

export const SEARCH_DAILY_LIMIT = 30;
export const MIN_SEARCH_QUERY_CHARS = 2;
export const MAX_SEARCH_QUERY_CHARS = 200;
export const SEARCH_LIMIT = 20;
export const SEARCH_LIMIT_MESSAGE = "Daily search limit reached. Try again later.";
export const SEARCH_UNAVAILABLE_MESSAGE = "Search is unavailable right now.";
export const SEARCH_EMPTY_MESSAGE = "Nothing similar in the last 30 days.";

export interface SearchItem {
  id: string;
  url: string;
  title: string;
  source_name: string;
  language: "fi" | "en";
  type: "article" | "video";
  published_at: string;
  score: number;
  feedback_kind: "like" | "not_interested" | "seen" | null;
}

export type SearchStatus =
  | "idle"
  | "ok"
  | "unauthenticated"
  | "invalid_input"
  | "limit_reached"
  | "unavailable";

export interface SearchState {
  status: SearchStatus;
  items: SearchItem[];
  remaining: number | null;
  renderedAt: string | null;
  message: string | null;
}

interface CountFilter
  extends PromiseLike<{ count: number | null; error: { message: string } | null }> {
  eq: (column: string, value: string) => CountFilter;
  gte: (column: string, value: string) => CountFilter;
}

export interface SearchUserClient {
  auth: {
    getClaims: () => Promise<{
      data: { claims?: { sub?: unknown } } | null;
      error: unknown;
    }>;
  };
  rpc: {
    (
      fn: "reserve_llm_call",
      args: { p_kind: "search" },
    ): Promise<{ data: boolean | null; error: { message: string; code?: string } | null }>;
    (
      fn: "search_items",
      args: { p_query: string; p_limit: number },
    ): Promise<{ data: SearchItem[] | null; error: { message: string; code?: string } | null }>;
  };
  from: (table: "llm_usage") => {
    select: (columns: string, options: { count: "exact"; head: true }) => CountFilter;
  };
}

function logSearchFailure(status: number | string | null): void {
  console.error("search request failed", status);
}

function trimmedQuery(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length < MIN_SEARCH_QUERY_CHARS || trimmed.length > MAX_SEARCH_QUERY_CHARS) {
    return null;
  }
  return trimmed;
}

export async function readRemainingSearches(
  client: SearchUserClient,
  userId: string,
): Promise<number | null> {
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count, error } = await client
      .from("llm_usage")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("kind", "search")
      .gte("created_at", since);
    if (error || count === null) return null;
    return Math.max(0, SEARCH_DAILY_LIMIT - count);
  } catch {
    return null;
  }
}

export async function searchItemsForUser(input: {
  query: unknown;
  userClient: SearchUserClient;
  apiKey: string;
  fetchImpl?: typeof fetch;
}): Promise<SearchState> {
  const { data: claimsData, error: claimsError } = await input.userClient.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (claimsError || typeof userId !== "string" || userId.length === 0) {
    return {
      status: "unauthenticated",
      items: [],
      remaining: null,
      renderedAt: null,
      message: "Authentication required.",
    };
  }

  const query = trimmedQuery(input.query);
  if (query === null) {
    return {
      status: "invalid_input",
      items: [],
      remaining: await readRemainingSearches(input.userClient, userId),
      renderedAt: null,
      message: `Enter ${MIN_SEARCH_QUERY_CHARS} to ${MAX_SEARCH_QUERY_CHARS} characters.`,
    };
  }

  if (input.apiKey.trim().length === 0) {
    return {
      status: "unavailable",
      items: [],
      remaining: await readRemainingSearches(input.userClient, userId),
      renderedAt: null,
      message: SEARCH_UNAVAILABLE_MESSAGE,
    };
  }

  const reserved = await input.userClient.rpc("reserve_llm_call", { p_kind: "search" });
  if (reserved.error || reserved.data === null) {
    if (reserved.error) logSearchFailure(reserved.error.code ?? null);
    return {
      status: "unavailable",
      items: [],
      remaining: await readRemainingSearches(input.userClient, userId),
      renderedAt: null,
      message: SEARCH_UNAVAILABLE_MESSAGE,
    };
  }
  if (reserved.data === false) {
    return {
      status: "limit_reached",
      items: [],
      remaining: await readRemainingSearches(input.userClient, userId),
      renderedAt: null,
      message: SEARCH_LIMIT_MESSAGE,
    };
  }

  let vector: number[];
  try {
    const vectors = await embedPreferenceDescriptions({
      texts: [query],
      apiKey: input.apiKey,
      ...(input.fetchImpl === undefined ? {} : { fetchImpl: input.fetchImpl }),
    });
    const first = vectors[0];
    if (!first) {
      logSearchFailure(null);
      return {
        status: "unavailable",
        items: [],
        remaining: await readRemainingSearches(input.userClient, userId),
        renderedAt: null,
        message: SEARCH_UNAVAILABLE_MESSAGE,
      };
    }
    vector = first;
  } catch (error) {
    const status =
      error && typeof error === "object" && "status" in error && typeof error.status === "number"
        ? error.status
        : null;
    logSearchFailure(status);
    return {
      status: "unavailable",
      items: [],
      remaining: await readRemainingSearches(input.userClient, userId),
      renderedAt: null,
      message: SEARCH_UNAVAILABLE_MESSAGE,
    };
  }

  const result = await input.userClient.rpc("search_items", {
    p_query: `[${vector.join(",")}]`,
    p_limit: SEARCH_LIMIT,
  });
  if (result.error || !Array.isArray(result.data)) {
    logSearchFailure(result.error?.code ?? null);
    return {
      status: "unavailable",
      items: [],
      remaining: await readRemainingSearches(input.userClient, userId),
      renderedAt: null,
      message: SEARCH_UNAVAILABLE_MESSAGE,
    };
  }

  return {
    status: "ok",
    items: result.data,
    remaining: await readRemainingSearches(input.userClient, userId),
    renderedAt: new Date().toISOString(),
    message: null,
  };
}
