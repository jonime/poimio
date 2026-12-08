import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const enabled = process.env.SUPABASE_INTEGRATION === "1";
const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const options = {
  auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
};

describe.skipIf(!enabled || !anonKey || !serviceKey)("account deletion", () => {
  const service = createClient(url, serviceKey ?? "test-key", options);
  const clientA = createClient(url, anonKey ?? "test-key", options);
  const clientB = createClient(url, anonKey ?? "test-key", options);
  const suffix = randomUUID();
  const password = `Account-delete-${suffix}Aa1!`;
  const embedding = `[${new Array<number>(512).fill(0).join(",")}]`;
  let userA = "";
  let userB = "";
  let source = "";
  let item = "";

  beforeAll(async () => {
    const users = await Promise.all(
      ["a", "b"].map((name) =>
        service.auth.admin.createUser({
          email: `account-delete-${name}-${suffix}@example.test`,
          password,
          email_confirm: true,
        }),
      ),
    );
    if (users.some((result) => result.error || !result.data.user))
      throw new Error("User setup failed");
    userA = users[0]?.data.user?.id ?? "";
    userB = users[1]?.data.user?.id ?? "";

    const signIns = await Promise.all(
      [clientA, clientB].map((client, index) =>
        client.auth.signInWithPassword({
          email: `account-delete-${index === 0 ? "a" : "b"}-${suffix}@example.test`,
          password,
        }),
      ),
    );
    if (signIns.some((result) => result.error)) throw new Error("Sign-in failed");

    const sourceResult = await service
      .from("sources")
      .insert({
        name: `Account deletion ${suffix}`,
        feed_url: `https://account-delete.example/${suffix}/feed`,
        kind: "rss",
        language: "en",
        is_active: true,
      })
      .select("id")
      .single();
    if (sourceResult.error) throw sourceResult.error;
    source = sourceResult.data.id;
    const itemResult = await service
      .from("content_items")
      .insert({
        source_id: source,
        type: "article",
        url: `https://account-delete.example/${suffix}/item`,
        title: "Account deletion item",
        summary: "Summary",
        summary_origin: "feed",
        enrichment_status: "completed",
        language: "en",
        published_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (itemResult.error) throw itemResult.error;
    item = itemResult.data.id;
  });

  afterAll(async () => {
    for (const id of [userA, userB]) if (id) await service.auth.admin.deleteUser(id);
    if (source) {
      expect(
        (await service.from("content_items").delete().eq("source_id", source)).error,
      ).toBeNull();
      expect((await service.from("sources").delete().eq("id", source)).error).toBeNull();
    }
  });

  it("cascades every per-user row and prevents old sessions from recreating data", async () => {
    const perUserRows = [
      [
        "feedback",
        [
          { user_id: userA, item_id: item, kind: "like", via: "button" },
          { user_id: userB, item_id: item, kind: "like", via: "button" },
        ],
      ],
      [
        "feed_preferences",
        [userA, userB].map((user_id) => ({
          user_id,
          label: "Space",
          direction: "more",
          description_fi: "Avaruus",
          description_en: "Space",
          embedding_fi: embedding,
          embedding_en: embedding,
          embedding_model: "test",
        })),
      ],
      [
        "llm_usage",
        [
          { user_id: userA, kind: "preferences" },
          { user_id: userB, kind: "preferences" },
        ],
      ],
      [
        "hidden_sources",
        [
          { user_id: userA, source_id: source },
          { user_id: userB, source_id: source },
        ],
      ],
      [
        "item_clicks",
        [
          { user_id: userA, item_id: item },
          { user_id: userB, item_id: item },
        ],
      ],
      ["admins", [{ user_id: userA }, { user_id: userB }]],
      [
        "feedback_events",
        [userA, userB].map((user_id) => ({
          user_id,
          item_id: item,
          action: "set",
          kind: "like",
          via: "button",
        })),
      ],
      [
        "feed_served",
        [userA, userB].map((user_id) => ({
          user_id,
          page_id: randomUUID(),
          item_id: item,
          card_position: 1,
          representative_id: item,
          reason: "recent",
          served_at: new Date().toISOString(),
        })),
      ],
    ] as const;

    for (const [table, rows] of perUserRows) {
      const result = await service.from(table).insert([...rows]);
      expect(result.error, table).toBeNull();
    }

    const session = await clientA.auth.getSession();
    expect(session.data.session?.access_token).toBeTruthy();
    expect((await service.auth.admin.deleteUser(userA)).error).toBeNull();
    userA = "";

    const deletedId = session.data.session?.user.id;
    expect(deletedId).toBeTruthy();
    for (const [table] of perUserRows) {
      const own = await service
        .from(table)
        .select("user_id", { count: "exact", head: true })
        .eq("user_id", deletedId);
      expect(own.error, table).toBeNull();
      expect(own.count, table).toBe(0);
      const other = await service
        .from(table)
        .select("user_id", { count: "exact", head: true })
        .eq("user_id", userB);
      expect(other.error, table).toBeNull();
      expect(other.count, table).toBe(1);
    }
    expect((await service.auth.admin.getUserById(deletedId ?? "")).data.user).toBeNull();
    expect((await service.from("sources").select("id").eq("id", source).single()).error).toBeNull();
    expect(
      (await service.from("content_items").select("id").eq("id", item).single()).error,
    ).toBeNull();

    expect((await clientA.auth.getUser()).error).not.toBeNull();
    expect((await clientA.auth.refreshSession()).error).not.toBeNull();
    expect(
      (
        await clientA.rpc("set_feedback", {
          p_item_id: item,
          p_kind: "like",
          p_via: "button",
        })
      ).error,
    ).not.toBeNull();
    expect((await clientA.rpc("record_click", { p_item_id: item })).error).not.toBeNull();
    expect(
      (
        await clientA.from("feed_served").insert({
          page_id: randomUUID(),
          item_id: item,
          card_position: 1,
          representative_id: item,
          reason: "recent",
          served_at: new Date().toISOString(),
        })
      ).error,
    ).not.toBeNull();

    for (const table of ["feedback", "item_clicks", "feed_served"]) {
      const result = await service
        .from(table)
        .select("user_id", { count: "exact", head: true })
        .eq("user_id", deletedId);
      expect(result.count, table).toBe(0);
    }
  });

  it("expires every auth cookie chunk on the redirect response", async () => {
    const created = await service.auth.admin.createUser({
      email: `account-delete-cookie-${suffix}@example.test`,
      password,
      email_confirm: true,
      user_metadata: { large_value: "x".repeat(6_000) },
    });
    if (created.error || !created.data.user) throw new Error("Cookie test user setup failed");

    const userId = created.data.user.id;
    const cookies = new Map<string, { value: string; options?: Record<string, unknown> }>();
    let response = NextResponse.next();
    const browserServerClient = createServerClient(url, anonKey ?? "test-key", {
      cookies: {
        getAll() {
          return [...cookies].map(([name, cookie]) => ({ name, value: cookie.value }));
        },
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            if (value) cookies.set(name, { value, options });
            else cookies.delete(name);
            response.cookies.set(name, value, options);
          }
        },
      },
      auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: true },
    });

    try {
      const signIn = await browserServerClient.auth.signInWithPassword({
        email: `account-delete-cookie-${suffix}@example.test`,
        password,
      });
      expect(signIn.error).toBeNull();
      const cookieNames = [...cookies.keys()].filter((name) => name.includes("auth-token"));
      expect(cookieNames.length).toBeGreaterThan(1);

      expect((await service.auth.admin.deleteUser(userId)).error).toBeNull();
      response = NextResponse.redirect(new URL("/?account=deleted", "http://localhost:3001"));
      await browserServerClient.auth.signOut({ scope: "local" });

      const setCookies = response.headers.getSetCookie();
      expect(response.headers.get("location")).toBe("http://localhost:3001/?account=deleted");
      for (const name of cookieNames) {
        const header = setCookies.find((value) => value.startsWith(`${name}=`));
        expect(header, name).toBeDefined();
        expect(header, name).toMatch(/(?:Max-Age=0|Expires=Thu, 01 Jan 1970)/i);
      }
    } finally {
      await service.auth.admin.deleteUser(userId);
    }
  });
});
