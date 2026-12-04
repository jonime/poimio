import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_EXPORT_PAGE_SIZE, readKeysetPages } from "@/lib/account-export";
import { GET } from "./route";

const { auth, createClient, from } = vi.hoisted(() => ({
  auth: { getUser: vi.fn() },
  createClient: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createClient }));

type TableRow = Record<string, unknown>;
type QueryResult = { data: TableRow[] | TableRow | null; error: unknown };

function queryClient(
  rows: Record<string, TableRow[] | undefined>,
  options: { errors?: Record<string, unknown>; unresolved?: string } = {},
) {
  from.mockImplementation((table: string) => {
    let cursor: unknown = null;
    let select: string | null = null;
    const builder: {
      select: (value: string) => typeof builder;
      order: () => typeof builder;
      limit: () => typeof builder;
      gt: (_column: string, value: unknown) => typeof builder;
      abortSignal: () => typeof builder;
      maybeSingle: () => Promise<QueryResult>;
      then: Promise<QueryResult>["then"];
    } = {
      select(value) {
        select = value;
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      gt(_column, value) {
        cursor = value;
        return builder;
      },
      abortSignal() {
        return builder;
      },
      maybeSingle() {
        return Promise.resolve({
          data: rows[table]?.[0] ?? null,
          error: options.errors?.[table] ?? null,
        });
      },
      // biome-ignore lint/suspicious/noThenProperty: This mock intentionally implements Supabase's thenable query builder.
      then(onFulfilled, onRejected) {
        const allRows = rows[table] ?? [];
        const key = select?.split(",")[0]?.replace(/\(.*/, "").trim();
        const matching =
          cursor == null
            ? allRows
            : allRows.filter(
                (row) => (row[key ?? ""] as number | string) > (cursor as number | string),
              );
        const result: Promise<QueryResult> =
          table === options.unresolved
            ? new Promise(() => {})
            : Promise.resolve({
                data: matching.slice(0, ACCOUNT_EXPORT_PAGE_SIZE),
                error: options.errors?.[table] ?? null,
              });
        return result.then(onFulfilled, onRejected);
      },
    };
    return builder;
  });
  createClient.mockResolvedValue({ auth, from });
}

const user = {
  id: "user-a",
  email: "person@example.test",
  created_at: "2026-01-01T00:00:00.000Z",
  last_sign_in_at: "2026-01-02T00:00:00.000Z",
  app_metadata: { provider: "google", secret: "exclude" },
  user_metadata: {
    full_name: "A Person",
    avatar_url: "https://images.example/avatar.png",
    provider_token: "exclude",
  },
  identities: [
    {
      provider: "google",
      identity_id: "google-id",
      created_at: "2026-01-01T00:00:00.000Z",
      last_sign_in_at: "2026-01-02T00:00:00.000Z",
      identity_data: { email: "person@example.test" },
    },
  ],
  access_token: "exclude",
};

beforeEach(() => {
  vi.resetAllMocks();
  auth.getUser.mockResolvedValue({ data: { user }, error: null });
  queryClient({});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("account data export", () => {
  it("returns 401 before reading tables when there is no user", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const response = await GET();

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(from).not.toHaveBeenCalled();
  });

  it("returns 503 before reading tables for an Auth error", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: new Error("auth failed") });
    const response = await GET();

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(from).not.toHaveBeenCalled();
  });

  it("returns 401 for an invalid session before reading tables", async () => {
    auth.getUser.mockResolvedValue({
      data: { user: null },
      error: { name: "AuthApiError", status: 401, message: "invalid JWT" },
    });
    const response = await GET();

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(from).not.toHaveBeenCalled();
  });

  it("exports an explicit account and per-user allowlist", async () => {
    queryClient({
      feedback: [
        {
          item_id: "item-a",
          kind: "like",
          via: "button",
          created_at: "2026-01-03T00:00:00.000Z",
          updated_at: "2026-01-03T00:00:00.000Z",
          content_items: {
            title: "A story",
            url: "https://publisher.example/story",
            sources: { name: "Publisher" },
          },
        },
      ],
      admins: [{ created_at: "2026-01-01T00:00:00.000Z" }],
    });

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(response.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="poimio-data-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(body.format_version).toBe(1);
    expect(body.account).toEqual({
      id: "user-a",
      email: "person@example.test",
      created_at: user.created_at,
      last_sign_in_at: user.last_sign_in_at,
      user_metadata: {
        full_name: "A Person",
        avatar_url: "https://images.example/avatar.png",
      },
      identities: [
        {
          provider: "google",
          identity_id: "google-id",
          created_at: "2026-01-01T00:00:00.000Z",
          last_sign_in_at: "2026-01-02T00:00:00.000Z",
        },
      ],
    });
    expect(body.feedback[0]).toMatchObject({
      item_id: "item-a",
      item_title: "A story",
      item_url: "https://publisher.example/story",
      source_name: "Publisher",
    });
    expect(body.admins).toEqual({ is_admin: true, created_at: "2026-01-01T00:00:00.000Z" });
    expect(JSON.stringify(body)).not.toContain("provider_token");
    expect(JSON.stringify(body)).not.toContain("access_token");
    expect(JSON.stringify(body)).not.toContain("app_metadata");
    expect(JSON.stringify(body)).not.toContain("user_id");
    expect(JSON.stringify(body)).not.toContain("embedding");
  });

  it("fails the whole export on a query error without logging payloads or provider errors", async () => {
    const consoleSpies = [
      vi.spyOn(console, "log").mockImplementation(() => {}),
      vi.spyOn(console, "info").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
      vi.spyOn(console, "error").mockImplementation(() => {}),
    ];
    queryClient({}, { errors: { feedback: new Error("sensitive provider details") } });

    const response = await GET();
    const body = await response.text();

    expect(response.status).toBe(500);
    expect(body).not.toContain("feedback");
    expect(body).not.toContain("sensitive");
    for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  });

  it("returns 413 instead of a truncated file when the serialized export is too large", async () => {
    queryClient({
      feedback: [
        {
          item_id: "item-large",
          kind: "like",
          via: "button",
          created_at: "2026-01-03T00:00:00.000Z",
          updated_at: "2026-01-03T00:00:00.000Z",
          content_items: {
            title: "x".repeat(4 * 1024 * 1024),
            url: "https://publisher.example/story",
            sources: { name: "Publisher" },
          },
        },
      ],
    });

    const response = await GET();
    expect(response.status).toBe(413);
    expect(response.headers.get("Content-Disposition")).toBeNull();
    expect(await response.text()).toContain("privacy@poimio.cc");
  });

  it("returns 413 when export work reaches the deadline", async () => {
    vi.useFakeTimers();
    queryClient({}, { unresolved: "feedback" });

    const responsePromise = GET();
    await vi.advanceTimersByTimeAsync(20_000);
    const response = await responsePromise;

    expect(response.status).toBe(413);
    expect(response.headers.get("Content-Disposition")).toBeNull();
  });
});

describe("keyset paging", () => {
  it("does not skip a row when the previous page's cursor row disappears", async () => {
    const rows = Array.from({ length: ACCOUNT_EXPORT_PAGE_SIZE + 1 }, (_, index) => index + 1).map(
      (id) => ({ id }),
    );
    let pages = 0;
    const exported = await readKeysetPages(
      async (cursor) => {
        const page = rows
          .filter((row) => typeof cursor !== "number" || row.id > cursor)
          .slice(0, ACCOUNT_EXPORT_PAGE_SIZE);
        pages += 1;
        if (pages === 1 && rows[ACCOUNT_EXPORT_PAGE_SIZE - 1]) {
          rows.splice(ACCOUNT_EXPORT_PAGE_SIZE - 1, 1);
        }
        return page;
      },
      (row) => row.id,
    );

    expect(exported.map((row) => row.id)).toEqual(
      Array.from({ length: ACCOUNT_EXPORT_PAGE_SIZE + 1 }, (_, index) => index + 1),
    );
  });
});
