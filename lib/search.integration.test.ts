import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const enabled = process.env.SUPABASE_INTEGRATION === "1";
const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:55321";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const model = "text-embedding-3-small@512";
const options = { auth: { autoRefreshToken: false, persistSession: false } };

const rawVector = (components: Record<number, number>) =>
  Array.from({ length: 512 }, (_, index) => components[index] ?? 0);
const toLiteral = (values: number[]) => `[${values.join(",")}]`;

const muFi = rawVector({ 10: 0.4 });
const muEn = rawVector({ 10: 0 });
const midpoint = rawVector({ 10: 0.2 });

const centeredMatch = (score: number, axis: number, mean: number[]) => {
  const values = rawVector({ 0: score, [axis]: Math.sqrt(1 - score ** 2) });
  return toLiteral(values.map((value, index) => value + (mean[index] ?? 0)));
};

describe.skipIf(!enabled || !anonKey || !serviceKey)("search_items and search usage", () => {
  const service = createClient(url, serviceKey || "unused", options);
  const anon = createClient(url, anonKey || "unused", options);
  const a = createClient(url, anonKey || "unused", options);
  const b = createClient(url, anonKey || "unused", options);
  const suffix = randomUUID();
  const password = `Test-${suffix}Aa1!`;
  const ids = new Map<string, string>();
  const sourceIds: string[] = [];
  const userIds: string[] = [];
  let originalMeans: Record<string, unknown>[] = [];
  let meansChanged = false;
  let otherSourceIds: string[] = [];

  function id(key: string): string {
    const value = ids.get(key);
    if (!value) throw new Error(`Missing fixture ${key}`);
    return value;
  }

  async function searchRpc(client: SupabaseClient, query: string | null, limit = 20) {
    const result = await client.rpc("search_items", {
      p_query: query,
      p_limit: limit,
    });
    if (result.error) throw new Error(result.error.message);
    return result.data as Array<{
      id: string;
      url: string;
      title: string;
      source_name: string;
      language: string;
      type: string;
      published_at: string;
      score: number;
      feedback_kind: string | null;
    }>;
  }

  async function insert(table: string, value: Record<string, unknown> | Record<string, unknown>[]) {
    const result = await service.from(table).insert(value);
    if (result.error) throw new Error(`${table}: ${result.error.message}`);
  }

  const queryForAxis0 = toLiteral(
    rawVector({ 0: 1 }).map((value, index) => value + (midpoint[index] ?? 0)),
  );

  beforeAll(async () => {
    const existing = await service.from("sources").select("id");
    if (existing.error) throw new Error(existing.error.message);
    otherSourceIds = existing.data.map((row) => row.id);

    const means = await service
      .from("embedding_language_means")
      .select("*")
      .eq("embedding_model", model);
    if (means.error) throw new Error(means.error.message);
    originalMeans = means.data;

    const saved = await service.from("embedding_language_means").upsert(
      [
        { embedding_model: model, language: "fi", mean: toLiteral(muFi), item_count: 50 },
        { embedding_model: model, language: "en", mean: toLiteral(muEn), item_count: 50 },
      ],
      { onConflict: "embedding_model,language" },
    );
    if (saved.error) throw new Error(saved.error.message);
    meansChanged = true;

    for (const [index, client] of [a, b].entries()) {
      const email = `search-${index}-${suffix}@example.test`;
      const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
      if (created.error || !created.data.user)
        throw new Error(created.error?.message ?? "Missing user");
      userIds.push(created.data.user.id);
      const signed = await client.auth.signInWithPassword({ email, password });
      if (signed.error) throw new Error(signed.error.message);
    }

    const sources = await service
      .from("sources")
      .insert(
        [true, true, false].map((active, index) => ({
          name: `Search ${index}`,
          feed_url: `https://search.example/${suffix}/${index}`,
          kind: "rss",
          language: "fi",
          is_active: active,
        })),
      )
      .select("id");
    if (sources.error) throw new Error(sources.error.message);
    sourceIds.push(...sources.data.map((row) => row.id));

    const definitions: Array<{
      key: string;
      embedding: string | null;
      source?: number;
      language?: string;
      age?: number;
      type?: "article" | "video";
      summary?: string;
      status?: string;
      model?: string | null;
    }> = [
      { key: "first", embedding: centeredMatch(0.7, 1, muFi) },
      { key: "duplicate", embedding: centeredMatch(0.69, 1, muFi) },
      { key: "cross", embedding: centeredMatch(0.6, 2, muEn), language: "en" },
      { key: "tie-a", embedding: centeredMatch(0.5, 3, muFi) },
      { key: "tie-b", embedding: centeredMatch(0.5, 4, muFi) },
      { key: "floor", embedding: centeredMatch(0.19, 5, muFi) },
      { key: "hidden", embedding: centeredMatch(0.45, 6, muFi), source: 1 },
      { key: "inactive", embedding: centeredMatch(0.65, 7, muFi), source: 2 },
      { key: "old", embedding: centeredMatch(0.65, 8, muFi), age: 31 },
      { key: "video-in-window", embedding: centeredMatch(0.4, 9, muFi), type: "video", age: 20 },
      { key: "future", embedding: centeredMatch(0.65, 11, muFi), age: -1 },
      { key: "pending", embedding: null, status: "pending", model: null, summary: "  " },
      { key: "no-embedding", embedding: null },
      { key: "old-model", embedding: centeredMatch(0.65, 12, muFi), model: "old-model" },
      { key: "zero", embedding: toLiteral(muFi) },
      ...Array.from({ length: 18 }, (_, index) => ({
        key: `extra-${index}`,
        embedding: centeredMatch(0.25, 20 + index, muFi),
      })),
    ];

    const inserted = await service
      .from("content_items")
      .insert(
        definitions.map((item) => ({
          source_id: sourceIds[item.source ?? 0],
          type: item.type ?? "article",
          url: `https://search.example/${suffix}/${item.key}`,
          title: item.key,
          summary: item.summary ?? "fixture",
          summary_origin: item.status ? null : "feed",
          enrichment_status: item.status ?? "completed",
          language: item.language ?? "fi",
          published_at: new Date(Date.now() - (item.age ?? 1) * 86400000).toISOString(),
          embedding: item.embedding,
          embedding_model: item.model === undefined ? model : item.model,
        })),
      )
      .select("id,title");
    if (inserted.error) throw new Error(inserted.error.message);
    for (const item of inserted.data) ids.set(item.title, item.id);
  });

  beforeEach(async () => {
    for (const table of ["feedback", "item_clicks", "hidden_sources", "llm_usage"]) {
      const result = await service.from(table).delete().in("user_id", userIds);
      if (result.error) throw new Error(result.error.message);
    }
    if (otherSourceIds.length) {
      await insert(
        "hidden_sources",
        userIds.flatMap((user_id) => otherSourceIds.map((source_id) => ({ user_id, source_id }))),
      );
    }
  });

  afterAll(async () => {
    for (const user of userIds) await service.auth.admin.deleteUser(user);
    if (sourceIds.length) {
      await service.from("content_items").delete().in("source_id", sourceIds);
      await service.from("sources").delete().in("id", sourceIds);
    }
    if (meansChanged) {
      const deleted = await service
        .from("embedding_language_means")
        .delete()
        .eq("embedding_model", model);
      if (deleted.error) throw new Error(`Could not restore means: ${deleted.error.message}`);
      if (originalMeans.length) {
        const restored = await service.from("embedding_language_means").insert(originalMeans);
        if (restored.error) throw new Error(`Could not restore means: ${restored.error.message}`);
      }
    }
  });

  it("scores with midpoint centering, matches cross-language, applies floor and tie order, and walks near-duplicates", async () => {
    const rows = await searchRpc(a, queryForAxis0, 4);
    const expectedTies = [id("tie-a"), id("tie-b")].sort();
    expect(rows.map((row) => row.id)).toEqual([id("first"), id("cross"), ...expectedTies]);
    expect(rows[0]?.score).toBeCloseTo(0.7, 5);
    expect(rows[1]?.language).toBe("en");
    expect(rows[1]?.score).toBeCloseTo(0.6, 5);

    const all = await searchRpc(a, queryForAxis0, 20);
    expect(all.map((row) => row.id)).toContain(id("video-in-window"));
    expect(all.every((row) => row.score >= 0.2)).toBe(true);
    for (const key of [
      "duplicate",
      "floor",
      "inactive",
      "old",
      "future",
      "pending",
      "no-embedding",
      "old-model",
      "zero",
    ]) {
      expect(all.map((row) => row.id)).not.toContain(id(key));
    }
  });

  it("excludes caller hidden sources, ignores other users' signals, and includes rated and opened items with feedback_kind", async () => {
    await insert("hidden_sources", [
      { user_id: userIds[0], source_id: sourceIds[1] },
      { user_id: userIds[1], source_id: sourceIds[0] },
    ]);
    await insert("feedback", [
      { user_id: userIds[0], item_id: id("first"), kind: "like", via: "button" },
      { user_id: userIds[0], item_id: id("cross"), kind: "not_interested", via: "swipe" },
      { user_id: userIds[1], item_id: id("tie-a"), kind: "seen", via: "button" },
    ]);
    await insert("item_clicks", [
      { user_id: userIds[0], item_id: id("tie-b") },
      { user_id: userIds[1], item_id: id("first") },
    ]);

    const rows = await searchRpc(a, queryForAxis0, 20);
    expect(rows.map((row) => row.id)).not.toContain(id("hidden"));
    const rowsB = await searchRpc(b, queryForAxis0, 20);
    expect(rowsB.map((row) => row.id)).toContain(id("hidden"));
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get(id("first"))?.feedback_kind).toBe("like");
    expect(byId.get(id("cross"))?.feedback_kind).toBe("not_interested");
    expect(byId.get(id("tie-a"))?.feedback_kind).toBeNull();
    expect(byId.get(id("tie-b"))?.feedback_kind).toBeNull();
  });

  it("rejects anon, returns nothing for null, wrong-dimension, and zero vectors, and clamps limit", async () => {
    const anonCall = await anon.rpc("search_items", { p_query: queryForAxis0, p_limit: 5 });
    expect(anonCall.error?.code).toBe("42501");

    expect(await searchRpc(a, null, 20)).toEqual([]);
    expect(await searchRpc(a, "[1,0,0]", 20)).toEqual([]);
    expect(await searchRpc(a, toLiteral(midpoint), 20)).toEqual([]);

    expect(await searchRpc(a, queryForAxis0, 0)).toHaveLength(1);
    expect(await searchRpc(a, queryForAxis0, 50)).toHaveLength(20);
  });

  it("enforces 30 concurrent search reservations per 24h independently from preferences", async () => {
    const oldTimestamp = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    await insert(
      "llm_usage",
      Array.from({ length: 10 }, () => ({
        user_id: userIds[0],
        kind: "preferences",
      })),
    );
    await insert("llm_usage", {
      user_id: userIds[0],
      kind: "search",
      created_at: oldTimestamp,
    });
    await insert(
      "llm_usage",
      Array.from({ length: 29 }, () => ({
        user_id: userIds[0],
        kind: "search",
      })),
    );

    const prefBlocked = await a.rpc("reserve_llm_call", { p_kind: "preferences" });
    expect(prefBlocked.error).toBeNull();
    expect(prefBlocked.data).toBe(false);

    const [first, second] = await Promise.all([
      a.rpc("reserve_llm_call", { p_kind: "search" }),
      a.rpc("reserve_llm_call", { p_kind: "search" }),
    ]);
    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    expect([first.data, second.data].sort()).toEqual([false, true]);

    const otherUser = await b.rpc("reserve_llm_call", { p_kind: "search" });
    expect(otherUser.error).toBeNull();
    expect(otherUser.data).toBe(true);
  });

  it("excludes search reservations from usage_metrics preference_calls and user cohort", () => {
    const query = `do $test$
      declare
        u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
        u4 uuid := gen_random_uuid();
        result jsonb;
      begin
        delete from public.feedback_events;
        delete from public.feed_served;
        delete from public.item_clicks;
        delete from public.hidden_sources;
        delete from public.llm_usage;
        insert into auth.users (id) values (u1), (u2), (u3), (u4);
        insert into public.llm_usage (user_id, kind) values
          (u1, 'preferences'), (u2, 'preferences'),
          (u3, 'search'), (u4, 'search');
        result := public.usage_metrics();
        if result <> '{"suppressed":true}'::jsonb then
          raise exception 'search leaked into cohort: %', result;
        end if;
        insert into public.llm_usage (user_id, kind) values (u3, 'preferences');
        result := public.usage_metrics();
        if result#>>'{sections,activity,preference_calls,value}' <> '3' then
          raise exception 'unexpected preference_calls: %', result;
        end if;
        raise exception '__search_metrics_test_passed__';
      end $test$`;
    try {
      execFileSync("supabase", ["db", "query", "--local", "--output-format", "json", query], {
        encoding: "utf8",
        stdio: "pipe",
      });
      throw new Error("Fixture unexpectedly committed");
    } catch (error) {
      if (!(error instanceof Error) || !("stdout" in error) || !("stderr" in error)) throw error;
      const output = `${error.stdout} ${error.stderr}`;
      expect(output).toContain("__search_metrics_test_passed__");
    }
  });
});
