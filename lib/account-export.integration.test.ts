import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type User } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseSupabaseQueryResult } from "../test/supabase-query-result.ts";
import { buildAccountExport, exportedUserTableKeys } from "./account-export.ts";

const enabled = process.env.SUPABASE_INTEGRATION === "1";
const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:55321";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const options = {
  auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
};

const catalogQuery = `select c.relname as table_name,
  coalesce(bool_and(fk.confdeltype = 'c'), false) as cascades_on_delete
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_constraint fk
  on fk.conrelid = c.oid and fk.contype = 'f' and fk.confrelid = 'auth.users'::regclass
where n.nspname = 'public'
  and c.relkind in ('r', 'p')
  and (
    exists (
      select 1 from pg_attribute a
      where a.attrelid = c.oid and a.attname = 'user_id' and a.attnum > 0 and not a.attisdropped
    )
    or fk.oid is not null
  )
group by c.oid, c.relname
order by c.relname`;

function sql(query: string) {
  return parseSupabaseQueryResult(
    execFileSync("supabase", ["db", "query", "--local", "--output-format", "json", query], {
      encoding: "utf8",
    }),
  ).rows;
}

function sqlTransactionWithFixture(query: string) {
  const result = spawnSync(
    "supabase",
    [
      "db",
      "query",
      "--local",
      "--output-format",
      "json",
      `do $guard$
      declare
        fixture_rows jsonb;
      begin
        create table public.account_export_owner_fixture (
          owner_id uuid references auth.users (id) on delete cascade
        );
        select jsonb_agg(catalog) into fixture_rows from (${query}) as catalog;
        raise exception 'ACCOUNT_EXPORT_GUARD_FIXTURE:%', fixture_rows::text;
      end
      $guard$;`,
    ],
    { encoding: "utf8" },
  );
  if (result.status === 0) throw new Error("Completeness fixture transaction did not roll back.");
  const output = `${result.stdout}${result.stderr}`;
  const responseStart = output.indexOf('{"target"');
  if (responseStart < 0) throw new Error("Completeness fixture did not return a diagnostic.");
  const responseEnd = output.lastIndexOf("}");
  const response = JSON.parse(output.slice(responseStart, responseEnd + 1)) as {
    error?: { message?: string };
  };
  const marker = "ACCOUNT_EXPORT_GUARD_FIXTURE:";
  const markerAt = response.error?.message?.indexOf(marker) ?? -1;
  if (markerAt < 0 || !response.error?.message) {
    throw new Error("Completeness fixture diagnostic is missing.");
  }
  return JSON.parse(response.error.message.slice(markerAt + marker.length)) as unknown[];
}

describe.skipIf(!enabled || !anonKey || !serviceKey)("account export", () => {
  const service = createClient(url, serviceKey ?? "test-key", options);
  const clientA = createClient(url, anonKey ?? "test-key", options);
  const clientB = createClient(url, anonKey ?? "test-key", options);
  const suffix = randomUUID();
  const password = `Account-export-${suffix}Aa1!`;
  let userA = "";
  let userB = "";
  let authUserA: User;
  let source = "";
  let item = "";

  beforeAll(async () => {
    const users = await Promise.all(
      ["a", "b"].map((name) =>
        service.auth.admin.createUser({
          email: `account-export-${name}-${suffix}@example.test`,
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
          email: `account-export-${index === 0 ? "a" : "b"}-${suffix}@example.test`,
          password,
        }),
      ),
    );
    if (signIns.some((result) => result.error)) throw new Error("Sign-in failed");
    const verified = await clientA.auth.getUser();
    if (verified.error || !verified.data.user) throw new Error("User verification failed");
    authUserA = verified.data.user;

    const sourceResult = await service
      .from("sources")
      .insert({
        name: `Account export ${suffix}`,
        feed_url: `https://account-export.example/${suffix}/feed`,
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
        url: `https://account-export.example/${suffix}/item`,
        title: "Account export item",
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
    if (source) await service.from("sources").delete().eq("id", source);
  });

  it("exports all keyset pages for the caller and never exposes another user's rows", async () => {
    const events = Array.from({ length: 1_001 }, (_, index) => ({
      user_id: userA,
      item_id: item,
      action: "set",
      kind: "like",
      via: "button",
      created_at: new Date(Date.now() + index).toISOString(),
    }));
    expect((await service.from("feedback_events").insert(events)).error).toBeNull();
    expect(
      (
        await service.from("feedback_events").insert({
          user_id: userB,
          item_id: item,
          action: "set",
          kind: "like",
          via: "button",
        })
      ).error,
    ).toBeNull();
    expect(
      (
        await service.from("feed_preferences").insert({
          user_id: userA,
          label: "Space",
          direction: "more",
          description_fi: "Avaruus",
          description_en: "Space",
          embedding_fi: `[${new Array<number>(512).fill(0).join(",")}]`,
          embedding_en: `[${new Array<number>(512).fill(0).join(",")}]`,
          embedding_model: "text-embedding-test",
        })
      ).error,
    ).toBeNull();

    const exported = await buildAccountExport(clientA, authUserA);

    expect(exported.feedback_events).toHaveLength(1_001);
    expect(exported.feedback_events.every((row) => row.item_id === item)).toBe(true);
    expect(JSON.stringify(exported)).not.toContain(userB);
    expect(exported.feed_preferences).toEqual([
      expect.objectContaining({
        label: "Space",
        direction: "more",
        description_fi: "Avaruus",
        description_en: "Space",
      }),
    ]);
    expect(JSON.stringify(exported)).not.toContain("embedding");
  });
});

describe.skipIf(!enabled)("account export completeness guard", () => {
  it("maps every current user-owned table and requires cascading auth foreign keys", () => {
    const rows = sql(catalogQuery) as Array<{
      table_name: string;
      cascades_on_delete: boolean;
    }>;
    const exclusions = new Map<string, string>();

    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const exclusionReason = exclusions.get(row.table_name);
      expect(
        exportedUserTableKeys.includes(row.table_name as (typeof exportedUserTableKeys)[number]) ||
          (exclusionReason != null && exclusionReason.trim().length > 0),
        `${row.table_name} must be exported or explicitly excluded with a reason`,
      ).toBe(true);
      expect(row.cascades_on_delete).toBe(true);
    }
  });

  it("reports an owner_id fixture inside a rolled-back local transaction", () => {
    const rows = sqlTransactionWithFixture(catalogQuery) as Array<{
      table_name: string;
      cascades_on_delete: boolean;
    }>;

    expect(rows).toContainEqual({
      table_name: "account_export_owner_fixture",
      cascades_on_delete: true,
    });
    expect(
      (sql(catalogQuery) as Array<{ table_name: string }>).some(
        (row) => row.table_name === "account_export_owner_fixture",
      ),
    ).toBe(false);
  });
});
