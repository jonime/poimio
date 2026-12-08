import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseSupabaseQueryResult } from "../test/supabase-query-result.ts";

const enabled = process.env.SUPABASE_INTEGRATION === "1";
const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const model = "text-embedding-3-small@512";
const options = { auth: { autoRefreshToken: false, persistSession: false } };
const vector = (components: Record<number, number>) =>
  `[${Array.from({ length: 512 }, (_, index) => components[index] ?? 0).join(",")}]`;
const match = (score: number, axis: number) =>
  vector({ 0: score, [axis]: Math.sqrt(1 - score ** 2) });

describe.skipIf(!enabled || !anonKey || !serviceKey)("get_similar_items", () => {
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
  async function rpc(
    client: SupabaseClient,
    anchor = "anchor",
    limit = 10,
    exclude: string[] = [],
  ) {
    const result = await client.rpc("get_similar_items", {
      p_item_id: id(anchor),
      p_limit: limit,
      p_exclude_ids: exclude,
    });
    if (result.error) throw new Error(result.error.message);
    return result.data as Array<{ id: string; similarity: number; language: string }>;
  }
  async function insert(table: string, value: Record<string, unknown> | Record<string, unknown>[]) {
    const result = await service.from(table).insert(value);
    if (result.error) throw new Error(`${table}: ${result.error.message}`);
  }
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
      ["fi", "en"].map((language) => ({
        embedding_model: model,
        language,
        mean: vector({}),
        item_count: 50,
      })),
      { onConflict: "embedding_model,language" },
    );
    if (saved.error) throw new Error(saved.error.message);
    meansChanged = true;
    for (const [index, client] of [a, b].entries()) {
      const email = `similar-${index}-${suffix}@example.test`;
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
          name: `Similar ${index}`,
          feed_url: `https://similar.example/${suffix}/${index}`,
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
      { key: "anchor", embedding: vector({ 0: 1 }), age: 100 },
      { key: "first", embedding: match(0.7, 1) },
      { key: "duplicate", embedding: match(0.69, 1) },
      { key: "cross", embedding: match(0.6, 2), language: "en" },
      { key: "later", embedding: match(0.5, 3) },
      { key: "near-fi", embedding: match(0.9, 4) },
      { key: "near-en", embedding: match(0.9, 5), language: "en" },
      { key: "floor", embedding: match(0.19, 6) },
      { key: "hidden", embedding: match(0.65, 7), source: 1 },
      { key: "inactive", embedding: match(0.65, 8), source: 2 },
      { key: "old", embedding: match(0.65, 9), age: 31 },
      { key: "video-in-window", embedding: match(0.4, 12), type: "video", age: 20 },
      { key: "video-old", embedding: match(0.65, 13), type: "video", age: 31 },
      { key: "future", embedding: match(0.65, 10), age: -1 },
      { key: "pending", embedding: null, status: "pending", model: null, summary: "  " },
      { key: "no-embedding", embedding: null },
      { key: "old-model", embedding: match(0.65, 11), model: "old-model" },
      { key: "zero", embedding: vector({}) },
      ...Array.from({ length: 12 }, (_, index) => ({
        key: `extra${index}`,
        embedding: match(0.3, 20 + index),
      })),
    ];
    const inserted = await service
      .from("content_items")
      .insert(
        definitions.map((item) => ({
          source_id: sourceIds[item.source ?? 0],
          type: item.type ?? "article",
          url: `https://similar.example/${suffix}/${item.key}`,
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
    for (const table of ["feedback", "item_clicks", "hidden_sources"]) {
      const result = await service.from(table).delete().in("user_id", userIds);
      if (result.error) throw new Error(result.error.message);
    }
    if (otherSourceIds.length)
      await insert(
        "hidden_sources",
        userIds.flatMap((user_id) => otherSourceIds.map((source_id) => ({ user_id, source_id }))),
      );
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

  it("orders matches, removes near duplicates, applies the floor, and fills from later candidates", async () => {
    const rows = await rpc(a, "anchor", 3, [id("hidden")]);
    expect(rows.map((row) => row.id)).toEqual([id("first"), id("cross"), id("later")]);
    expect(rows.map((row) => row.similarity)).toEqual(
      [...rows.map((row) => row.similarity)].sort((x, y) => y - x),
    );
    expect(rows[1]?.language).toBe("en");
    const all = await rpc(a, "anchor", 10, [id("hidden")]);
    expect(all.map((row) => row.id)).toContain(id("video-in-window"));
    expect(all.every((row) => row.similarity >= 0.2 && row.similarity < 0.74)).toBe(true);
    for (const key of [
      "duplicate",
      "near-fi",
      "near-en",
      "floor",
      "old",
      "video-old",
      "future",
      "pending",
      "no-embedding",
      "old-model",
      "inactive",
      "zero",
    ])
      expect(all.map((row) => row.id)).not.toContain(id(key));
  });
  it("requires a language mean for both the anchor and candidates", async () => {
    const deleted = await service
      .from("embedding_language_means")
      .delete()
      .eq("embedding_model", model)
      .eq("language", "en");
    if (deleted.error) throw new Error(deleted.error.message);
    try {
      expect((await rpc(a, "anchor", 10, [id("hidden")])).map((row) => row.id)).not.toContain(
        id("cross"),
      );
      expect(await rpc(a, "cross")).toEqual([]);
    } finally {
      const restored = await service
        .from("embedding_language_means")
        .insert({ embedding_model: model, language: "en", mean: vector({}), item_count: 50 });
      expect(restored.error).toBeNull();
    }
  });
  it("excludes caller feedback, opens, hidden sources, and explicit IDs without using another user's signals", async () => {
    await insert("hidden_sources", [
      { user_id: userIds[0], source_id: sourceIds[1] },
      { user_id: userIds[1], source_id: sourceIds[0] },
    ]);
    await insert("feedback", [
      { user_id: userIds[0], item_id: id("first"), kind: "seen", via: "button" },
      { user_id: userIds[1], item_id: id("cross"), kind: "like", via: "button" },
    ]);
    await insert("item_clicks", [
      { user_id: userIds[0], item_id: id("cross") },
      { user_id: userIds[1], item_id: id("later") },
    ]);
    const rows = await rpc(a, "anchor", 10, [id("later")]);
    for (const key of ["first", "cross", "later", "hidden", "inactive"])
      expect(rows.map((row) => row.id)).not.toContain(id(key));
    expect(rows.some((row) => row.id === id("duplicate"))).toBe(true);
    const withoutExclusion = await rpc(a);
    expect(withoutExclusion.some((row) => row.id === id("later"))).toBe(true);
  });
  it("allows rated, opened, old, hidden and inactive anchors; rejects missing, ineligible and zero anchors", async () => {
    await insert("feedback", {
      user_id: userIds[0],
      item_id: id("anchor"),
      kind: "like",
      via: "button",
    });
    await insert("item_clicks", { user_id: userIds[0], item_id: id("anchor") });
    await insert("hidden_sources", { user_id: userIds[0], source_id: sourceIds[1] });
    expect((await rpc(a, "anchor")).length).toBeGreaterThan(0);
    expect((await rpc(a, "hidden")).length).toBeGreaterThan(0);
    expect((await rpc(a, "inactive")).length).toBeGreaterThan(0);
    expect(await rpc(a, "pending")).toEqual([]);
    expect(await rpc(a, "no-embedding")).toEqual([]);
    expect(await rpc(a, "old-model")).toEqual([]);
    expect(await rpc(a, "zero")).toEqual([]);
    const missing = await a.rpc("get_similar_items", { p_item_id: randomUUID() });
    expect(missing.error).toBeNull();
    expect(missing.data).toEqual([]);
  });
  it("ignores another user's hidden sources, feedback and opens", async () => {
    await insert("hidden_sources", { user_id: userIds[1], source_id: sourceIds[0] });
    await insert("feedback", {
      user_id: userIds[1],
      item_id: id("cross"),
      kind: "like",
      via: "button",
    });
    await insert("item_clicks", { user_id: userIds[1], item_id: id("later") });
    const rows = await rpc(a, "anchor", 3, [id("hidden")]);
    expect(rows.map((row) => row.id)).toEqual([id("first"), id("cross"), id("later")]);
  });
  it("clamps the limit and exclusions", async () => {
    expect((await rpc(a, "anchor", 0)).length).toBe(1);
    expect((await rpc(a, "anchor", 100)).length).toBe(10);
    const exclusions: string[] = [...Array.from({ length: 20 }, () => randomUUID()), id("first")];
    expect((await rpc(a, "anchor", 1, exclusions))[0]?.id).toBe(id("first"));
    exclusions[0] = id("first");
    expect((await rpc(a, "anchor", 1, exclusions))[0]?.id).not.toBe(id("first"));
  });
  it("denies anonymous and unauthenticated execution and declares secure attributes", async () => {
    const denied = await anon.rpc("get_similar_items", { p_item_id: id("anchor") });
    expect(denied.error).not.toBeNull();
    const result = execFileSync(
      "supabase",
      [
        "db",
        "query",
        "select p.provolatile = 's' as stable, not p.prosecdef as invoker, p.proconfig @> array['search_path=\"\"'] as empty_path, not has_function_privilege('anon', p.oid, 'execute') as anon_denied, has_function_privilege('authenticated', p.oid, 'execute') as authenticated_allowed from pg_proc p where p.oid = 'public.get_similar_items(uuid,integer,uuid[])'::regprocedure",
        "-o",
        "json",
      ],
      { encoding: "utf8" },
    );
    const [row] = parseSupabaseQueryResult(result).rows as Record<string, boolean>[];
    expect(Object.values(row ?? {})).toEqual([true, true, true, true, true]);
    const guard = spawnSync(
      "supabase",
      ["db", "query", `select * from public.get_similar_items('${id("anchor")}')`],
      { encoding: "utf8" },
    );
    expect(guard.status).not.toBe(0);
    expect(guard.stdout + guard.stderr).toContain("Authentication required");
  });
});
