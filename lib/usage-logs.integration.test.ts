import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseSupabaseQueryResult } from "../test/supabase-query-result.ts";

const enabled = process.env.SUPABASE_INTEGRATION === "1";
const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:55321";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const options = {
  auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
};

function sql(query: string) {
  return parseSupabaseQueryResult(
    execFileSync("supabase", ["db", "query", "--local", "--output-format", "json", query], {
      encoding: "utf8",
    }),
  );
}

describe.skipIf(!enabled || !anonKey || !serviceKey)("usage logs", () => {
  const anonymous = createClient(url, anonKey ?? "test-key", options);
  const service = createClient(url, serviceKey ?? "test-key", options);
  const a = createClient(url, anonKey ?? "test-key", options);
  const b = createClient(url, anonKey ?? "test-key", options);
  const suffix = randomUUID();
  const password = `Usage-${randomUUID()}Aa1!`;
  let userA = "";
  let userB = "";
  let source = "";
  let item = "";

  const served = () => ({
    page_id: randomUUID(),
    item_id: item,
    card_position: 1,
    representative_id: item,
    reason: "recent",
    served_at: new Date().toISOString(),
  });

  beforeAll(async () => {
    const users = await Promise.all(
      ["a", "b"].map((name) =>
        service.auth.admin.createUser({
          email: `usage-${name}-${suffix}@example.test`,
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
      [a, b].map((client, index) =>
        client.auth.signInWithPassword({
          email: `usage-${index === 0 ? "a" : "b"}-${suffix}@example.test`,
          password,
        }),
      ),
    );
    if (signIns.some((result) => result.error)) throw new Error("Sign-in failed");
    const sourceResult = await service
      .from("sources")
      .insert({
        name: `Usage ${suffix}`,
        feed_url: `https://usage.example/${suffix}/feed`,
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
        url: `https://usage.example/${suffix}/item`,
        title: "Usage item",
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

  beforeEach(async () => {
    for (const table of ["feedback", "feedback_events", "feed_served"]) {
      expect((await service.from(table).delete().in("user_id", [userA, userB])).error).toBeNull();
    }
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

  it("logs changes but not identical upserts or service maintenance", async () => {
    for (const [kind, via] of [
      ["like", "button"],
      ["like", "button"],
      ["seen", "button"],
      ["seen", "swipe"],
    ]) {
      expect(
        (await a.rpc("set_feedback", { p_item_id: item, p_kind: kind, p_via: via })).error,
      ).toBeNull();
    }
    expect((await service.from("content_items").delete().eq("id", item)).error).not.toBeNull();
    expect((await a.from("feedback").delete().eq("item_id", item)).error).toBeNull();
    const events = await a.from("feedback_events").select("action,kind,via").order("id");
    expect(events.error).toBeNull();
    expect(events.data).toEqual([
      { action: "set", kind: "like", via: "button" },
      { action: "set", kind: "seen", via: "button" },
      { action: "set", kind: "seen", via: "swipe" },
      { action: "clear", kind: "seen", via: null },
    ]);
    expect(
      (await a.rpc("set_feedback", { p_item_id: item, p_kind: "like", p_via: "button" })).error,
    ).toBeNull();
    expect(
      (await service.from("feedback").delete().eq("user_id", userA).eq("item_id", item)).error,
    ).toBeNull();
    expect((await a.from("feedback_events").select("id")).data).toHaveLength(5);
  });

  it("enforces owner access and append-only column grants on both logs", async () => {
    const event = { item_id: item, action: "set", kind: "like", via: "button" };
    const cases: Array<[string, Record<string, unknown>]> = [
      ["feedback_events", event],
      ["feed_served", served()],
    ];
    for (const [table, row] of cases) {
      expect((await a.from(table).insert(row)).error).toBeNull();
      expect((await a.from(table).select("id")).data).toHaveLength(1);
      expect((await b.from(table).select("id")).data).toEqual([]);
      expect((await b.from(table).insert({ ...row, user_id: userA })).error).not.toBeNull();
      expect((await a.from(table).update(row).eq("user_id", userA)).error).not.toBeNull();
      expect((await a.from(table).delete().eq("user_id", userA)).error).not.toBeNull();
      expect((await anonymous.from(table).select("id")).error).not.toBeNull();
      expect((await anonymous.from(table).insert(row)).error).not.toBeNull();
    }
  });

  it("accepts a captured token for an idempotent served-page insert", async () => {
    const session = await a.auth.getSession();
    const token = session.data.session?.access_token;
    expect(token).toBeTruthy();
    const client = createClient(url, anonKey ?? "test-key", {
      ...options,
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const row = served();
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await client.from("feed_served").upsert([row], {
        onConflict: "user_id,page_id,item_id",
        ignoreDuplicates: true,
      });
      expect(result.error).toBeNull();
    }
    const result = await a.from("feed_served").select("page_id,item_id,card_position,reason");
    expect(result.error).toBeNull();
    expect(result.data).toEqual([
      { page_id: row.page_id, item_id: item, card_position: 1, reason: "recent" },
    ]);
    expect((await b.from("feed_served").select("id")).data).toEqual([]);
  });

  it("prunes at most 10,000 old rows per table and preserves recent rows", async () => {
    sql(`with events as (
      insert into public.feedback_events (user_id,item_id,action,kind,via,created_at)
      select '${userA}', '${item}', 'set', 'like', 'button', now() - interval '31 days' from generate_series(1,10001)
    ), serves as (
      insert into public.feed_served (user_id,page_id,item_id,card_position,representative_id,reason,served_at)
      select '${userA}', gen_random_uuid(), '${item}', 1, '${item}', 'recent', now() - interval '31 days' from generate_series(1,10001)
    ) select true as inserted`);
    expect(
      (
        await a
          .from("feedback_events")
          .insert({ item_id: item, action: "set", kind: "like", via: "button" })
      ).error,
    ).toBeNull();
    expect((await a.from("feed_served").insert(served())).error).toBeNull();
    expect((await anonymous.rpc("prune_usage_logs")).error).not.toBeNull();
    expect((await a.rpc("prune_usage_logs")).error).not.toBeNull();
    // The full batch runs over direct SQL: PostgREST enforces an 8 s statement timeout that
    // shared CI runners occasionally exceed. The service-role RPC path is covered below.
    sql("select public.prune_usage_logs()");
    for (const table of ["feedback_events", "feed_served"]) {
      const result = await service
        .from(table)
        .select("id", { count: "exact", head: true })
        .eq("user_id", userA);
      expect(result.count).toBe(2);
    }
    expect((await service.rpc("prune_usage_logs")).error).toBeNull();
    for (const table of ["feedback_events", "feed_served"]) {
      const result = await service
        .from(table)
        .select("id", { count: "exact", head: true })
        .eq("user_id", userA);
      expect(result.count).toBe(1);
    }
  }, 15_000);

  it("removes feedback and both logs on account deletion without creating events", async () => {
    const email = `usage-delete-${suffix}@example.test`;
    const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error || !created.data.user) throw new Error("User setup failed");
    const id = created.data.user.id;
    const client = createClient(url, anonKey ?? "test-key", options);
    try {
      expect((await client.auth.signInWithPassword({ email, password })).error).toBeNull();
      expect(
        (await client.rpc("set_feedback", { p_item_id: item, p_kind: "like", p_via: "button" }))
          .error,
      ).toBeNull();
      expect((await client.from("feed_served").insert(served())).error).toBeNull();
      expect((await service.auth.admin.deleteUser(id)).error).toBeNull();
      for (const table of ["feedback", "feedback_events", "feed_served"]) {
        const result = await service
          .from(table)
          .select("user_id", { count: "exact", head: true })
          .eq("user_id", id);
        expect(result.error).toBeNull();
        expect(result.count).toBe(0);
      }
    } finally {
      await service.auth.admin.deleteUser(id);
    }
  });

  it("restricts the functions and installs the requested indexes", () => {
    const result = sql(`select
      not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where p.oid = 'public.prune_usage_logs()'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE') as public_denied,
      not has_function_privilege('anon', 'public.prune_usage_logs()', 'execute') as anon_denied,
      not has_function_privilege('authenticated', 'public.prune_usage_logs()', 'execute') as authenticated_denied,
      has_function_privilege('service_role', 'public.prune_usage_logs()', 'execute') as service_allowed,
      (select bool_and(relrowsecurity) from pg_class where oid in
        ('public.feedback_events'::regclass, 'public.feed_served'::regclass)) as rls,
      not has_column_privilege('authenticated', 'public.feedback_events', 'user_id', 'insert')
        and not has_column_privilege('authenticated', 'public.feedback_events', 'id', 'insert')
        and not has_column_privilege('authenticated', 'public.feedback_events', 'created_at', 'insert')
        and not has_column_privilege('authenticated', 'public.feed_served', 'user_id', 'insert')
        and not has_column_privilege('authenticated', 'public.feed_served', 'id', 'insert') as protected_columns,
      exists (select 1 from pg_trigger where tgrelid = 'public.feedback'::regclass
        and tgname = 'feedback_event' and not tgisinternal) as trigger_installed,
      (select bool_and(not prosecdef and proconfig = array['search_path=""']) from pg_proc
        where oid in ('public.prune_usage_logs()'::regprocedure, 'public.log_feedback_event()'::regprocedure)) as invoker_empty_path,
      (select count(*) from pg_indexes where schemaname = 'public' and indexname in
        ('feedback_events_created_at_idx', 'feedback_events_user_item_created_idx', 'feed_served_served_at_idx', 'feed_served_user_item_served_idx')) as indexes,
      (select bool_and(
        indexdef like '%(created_at, id)' or indexdef like '%(served_at, id)'
      ) from pg_indexes where schemaname = 'public' and indexname in
        ('feedback_events_created_at_idx', 'feed_served_served_at_idx')) as ordered_prune_indexes`);
    expect(result.rows[0]).toMatchObject({
      public_denied: true,
      anon_denied: true,
      authenticated_denied: true,
      service_allowed: true,
      rls: true,
      protected_columns: true,
      trigger_installed: true,
      invoker_empty_path: true,
      indexes: 4,
      ordered_prune_indexes: true,
    });
  });
});
