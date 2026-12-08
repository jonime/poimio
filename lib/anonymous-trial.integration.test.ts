import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const enabled = process.env.SUPABASE_INTEGRATION === "1";
const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const options = { auth: { autoRefreshToken: false, persistSession: false } };
const vector = `[${Array.from({ length: 512 }, (_, i) => (i === 0 ? 1 : 0)).join(",")}]`;

describe.skipIf(!enabled || !anonKey || !serviceKey)("anonymous trial isolation and access", () => {
  const service = createClient(url, serviceKey || "unused", options);
  const a = createClient(url, anonKey || "unused", options);
  const b = createClient(url, anonKey || "unused", options);
  const users: string[] = [];
  let sourceId: string;
  let itemId: string;
  let preferenceId: string;

  beforeAll(async () => {
    for (const client of [a, b]) {
      const result = await client.auth.signInAnonymously();
      if (result.error || !result.data.user) throw new Error(result.error?.message ?? "No user");
      users.push(result.data.user.id);
      const claims = await client.auth.getClaims();
      expect(claims.data?.claims?.is_anonymous).toBe(true);
      expect(claims.data?.claims?.role).toBe("authenticated");
    }
    const source = await service
      .from("sources")
      .insert({
        name: "Trial integration",
        feed_url: `https://trial.example/${randomUUID()}`,
        kind: "rss",
        language: "en",
        is_active: true,
      })
      .select("id")
      .single();
    if (source.error) throw new Error(source.error.message);
    sourceId = source.data.id;
    const item = await service
      .from("content_items")
      .insert({
        source_id: sourceId,
        type: "article",
        url: `https://trial.example/${randomUUID()}`,
        title: "Trial integration",
        language: "en",
        published_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (item.error) throw new Error(item.error.message);
    itemId = item.data.id;
    const preference = await service
      .from("feed_preferences")
      .insert({
        user_id: users[1],
        label: "B preference",
        direction: "more",
        description_fi: "Kuvaus",
        description_en: "Description",
        embedding_fi: vector,
        embedding_en: vector,
        embedding_model: "text-embedding-3-small@512",
      })
      .select("id")
      .single();
    if (preference.error) throw new Error(preference.error.message);
    preferenceId = preference.data.id;
    for (const [table, row] of [
      ["hidden_sources", { user_id: users[1], source_id: sourceId }],
      ["item_clicks", { user_id: users[1], item_id: itemId }],
      ["llm_usage", { user_id: users[1], kind: "search" }],
      [
        "feedback_events",
        { user_id: users[1], item_id: itemId, action: "set", kind: "like", via: "button" },
      ],
      [
        "feed_served",
        {
          user_id: users[1],
          item_id: itemId,
          page_id: randomUUID(),
          card_position: 0,
          representative_id: itemId,
          reason: "recent",
          served_at: new Date().toISOString(),
        },
      ],
    ] as const) {
      const result = await service.from(table).insert(row);
      if (result.error) throw new Error(`${table}: ${result.error.message}`);
    }
    const feedback = await b.rpc("set_feedback", {
      p_item_id: itemId,
      p_kind: "like",
      p_via: "button",
    });
    if (feedback.error) throw new Error(feedback.error.message);
  });

  afterAll(async () => {
    for (const id of users) await service.auth.admin.deleteUser(id);
    if (itemId) await service.from("content_items").delete().eq("id", itemId);
    if (sourceId) await service.from("sources").delete().eq("id", sourceId);
  });

  it("does not expose the other trial's per-user rows", async () => {
    for (const table of [
      "feedback",
      "feed_preferences",
      "hidden_sources",
      "item_clicks",
      "llm_usage",
      "feedback_events",
      "feed_served",
    ]) {
      const result = await a.from(table).select("user_id").eq("user_id", users[1]);
      expect(result.error, table).toBeNull();
      expect(result.data, table).toEqual([]);
    }
  });

  it("cannot modify another trial's feedback, preferences, or hidden sources", async () => {
    for (const [table, key, value] of [
      ["feedback", "item_id", itemId],
      ["feed_preferences", "id", preferenceId],
      ["hidden_sources", "source_id", sourceId],
    ] as const) {
      const deleted = await a.from(table).delete().eq("user_id", users[1]).eq(key, value).select();
      expect(deleted.error, table).toBeNull();
      expect(deleted.data, table).toEqual([]);
    }
    const update = await a
      .from("feed_preferences")
      .update({ direction: "less" })
      .eq("id", preferenceId)
      .select();
    expect(update.error).toBeNull();
    expect(update.data).toEqual([]);
    const forged = await a
      .from("feedback")
      .insert({ user_id: users[1], item_id: itemId, kind: "seen", via: "button" });
    expect(forged.error?.code).toBe("42501");
    const stillThere = await b.from("feedback").select("kind").eq("item_id", itemId).single();
    expect(stillThere.data?.kind).toBe("like");
  });

  it("can use feed, feedback, search and tuning with the usual per-user limits", async () => {
    const feed = await a.rpc("get_feed", { p_limit: 1 });
    expect(feed.error).toBeNull();
    expect(Array.isArray(feed.data)).toBe(true);
    const feedback = await a.rpc("set_feedback", {
      p_item_id: itemId,
      p_kind: "seen",
      p_via: "button",
    });
    expect(feedback.error).toBeNull();
    const search = await a.rpc("search_items", { p_query: vector, p_limit: 1 });
    expect(search.error).toBeNull();
    for (const [kind, limit] of [
      ["preferences", 10],
      ["search", 30],
    ] as const) {
      for (let i = 0; i < limit; i++) {
        const reservation = await a.rpc("reserve_llm_call", { p_kind: kind });
        expect(reservation.error).toBeNull();
        expect(reservation.data).toBe(true);
      }
      const blocked = await a.rpc("reserve_llm_call", { p_kind: kind });
      expect(blocked.error).toBeNull();
      expect(blocked.data).toBe(false);
      const other = await b.rpc("reserve_llm_call", { p_kind: kind });
      expect(other.error).toBeNull();
      expect(other.data).toBe(true);
    }
  });
});
