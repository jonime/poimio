import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseSupabaseQueryResult } from "../test/supabase-query-result.ts";
import { cleanupExpiredTrials } from "./anonymous-trial-cleanup";

const enabled = process.env.SUPABASE_INTEGRATION === "1";
const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:55321";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const options = { auth: { autoRefreshToken: false, persistSession: false } };

describe.skipIf(!enabled || !anonKey || !serviceKey)("expired anonymous trial cleanup", () => {
  const service = createClient(url, serviceKey || "unused", options);
  const anonymous = createClient(url, anonKey || "unused", options);
  const trial = createClient(url, anonKey || "unused", options);
  const recent = createClient(url, anonKey || "unused", options);
  const upgrading = createClient(url, anonKey || "unused", options);
  const ids: string[] = [];
  let sourceId = "";
  let itemId = "";

  function sql(query: string) {
    execFileSync("supabase", ["db", "query", "--local", "--output-format", "json", query], {
      encoding: "utf8",
      stdio: "pipe",
    });
  }

  beforeAll(async () => {
    for (const client of [trial, recent, upgrading]) {
      const signed = await client.auth.signInAnonymously();
      if (signed.error || !signed.data.user)
        throw new Error(signed.error?.message ?? "Missing user");
      ids.push(signed.data.user.id);
    }
    const permanent = await service.auth.admin.createUser({
      email: `cleanup-${randomUUID()}@example.test`,
      password: `Test-${randomUUID()}Aa1!`,
      email_confirm: true,
    });
    if (permanent.error || !permanent.data.user)
      throw new Error(permanent.error?.message ?? "Missing user");
    ids.push(permanent.data.user.id);
    sql(
      `update auth.users set created_at = '0001-01-01 00:00:00+00' where id in ('${ids[0]}', '${ids[2]}', '${ids[3]}')`,
    );

    const source = await service
      .from("sources")
      .insert({
        name: "Trial cleanup",
        feed_url: `https://cleanup.example/${randomUUID()}`,
        kind: "rss",
        language: "en",
        is_active: true,
      })
      .select("id")
      .single();
    if (source.error) throw source.error;
    sourceId = source.data.id;
    const item = await service
      .from("content_items")
      .insert({
        source_id: sourceId,
        type: "article",
        url: `https://cleanup.example/${randomUUID()}`,
        title: "Trial cleanup",
        language: "en",
        published_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (item.error) throw item.error;
    itemId = item.data.id;
    for (const client of [trial, upgrading]) {
      const feedback = await client.rpc("set_feedback", {
        p_item_id: itemId,
        p_kind: "like",
        p_via: "button",
      });
      if (feedback.error) throw feedback.error;
    }
  });

  afterAll(async () => {
    for (const id of ids) await service.auth.admin.deleteUser(id);
    if (itemId) await service.from("content_items").delete().eq("id", itemId);
    if (sourceId) await service.from("sources").delete().eq("id", sourceId);
  });

  it("restricts the bounded lookup to the service role", async () => {
    expect((await anonymous.rpc("expired_anonymous_user_ids")).error).not.toBeNull();
    expect((await trial.rpc("expired_anonymous_user_ids")).error).not.toBeNull();
    const candidates = await service.rpc("expired_anonymous_user_ids");
    expect(candidates.error).toBeNull();
    const found = candidates.data.map((row: { id: string }) => row.id);
    expect(found).toContain(ids[0]);
    expect(found).toContain(ids[2]);
    expect(found).not.toContain(ids[1]);
    expect(found).not.toContain(ids[3]);
    expect(found.length).toBeLessThanOrEqual(50);

    const result = parseSupabaseQueryResult(
      execFileSync(
        "supabase",
        [
          "db",
          "query",
          "--local",
          "--output-format",
          "json",
          `
        select
          not prosecdef as invoker,
          proconfig @> array['search_path=""'] as empty_search_path,
          has_column_privilege('service_role', 'auth.users', 'id', 'SELECT') as can_select_id,
          has_column_privilege('service_role', 'auth.users', 'created_at', 'SELECT') as can_select_created,
          has_column_privilege('service_role', 'auth.users', 'is_anonymous', 'SELECT') as can_select_anonymous,
          not has_column_privilege('service_role', 'auth.users', 'email', 'SELECT') as cannot_select_email,
          not has_table_privilege('service_role', 'auth.users', 'DELETE') as cannot_delete_users
        from pg_proc where oid = 'public.expired_anonymous_user_ids()'::regprocedure
      `,
        ],
        { encoding: "utf8", stdio: "pipe" },
      ),
    );
    expect(result.rows[0]).toEqual({
      invoker: true,
      empty_search_path: true,
      can_select_id: true,
      can_select_created: true,
      can_select_anonymous: true,
      cannot_select_email: true,
      cannot_delete_users: true,
    });
  });

  it("deletes expired trials and cascades their data, while retaining newer and upgraded users", async () => {
    const candidates = await service.rpc("expired_anonymous_user_ids");
    expect(candidates.error).toBeNull();
    const fixtureIds = new Set([ids[0], ids[2]]);
    const selected = candidates.data.filter((row: { id: string }) => fixtureIds.has(row.id));
    expect(selected).toHaveLength(2);

    // Simulate an upgrade after selection; the cleanup must recheck before deleting.
    sql(`update auth.users set is_anonymous = false where id = '${ids[2]}'`);
    const scopedClient = {
      rpc: async () => ({ data: selected, error: null }),
      auth: { admin: service.auth.admin },
    } as unknown as SupabaseClient;
    await cleanupExpiredTrials(scopedClient);

    expect((await service.auth.admin.getUserById(ids[0] ?? "")).error?.status).toBe(404);
    for (const id of [ids[1], ids[2], ids[3]]) {
      if (!id) throw new Error("Missing fixture ID");
      expect((await service.auth.admin.getUserById(id)).data.user?.id).toBe(id);
    }
    const oldData = await service.from("feedback").select("user_id").eq("user_id", ids[0]);
    const upgradedData = await service.from("feedback").select("user_id").eq("user_id", ids[2]);
    expect(oldData.error).toBeNull();
    expect(oldData.data).toEqual([]);
    expect(upgradedData.error).toBeNull();
    expect(upgradedData.data).toHaveLength(1);
  });
});
