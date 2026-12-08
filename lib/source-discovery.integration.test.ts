import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseSupabaseQueryResult } from "../test/supabase-query-result.ts";
import { createIngestDb } from "./db.ts";
import { describeApprovedCandidate } from "./source-descriptions.ts";
import { evaluateDiscoveryFeeds, readPages, scanInactiveCatalog } from "./source-discovery-scan.ts";
import { isLocalSupabaseProjectUrl } from "./supabase/local-project.ts";

const enabled = process.env.SUPABASE_INTEGRATION === "1";
const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

describe.skipIf(!enabled || anonKey == null || serviceKey == null)(
  "source discovery database access",
  () => {
    const options = {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
      },
    };
    const anonymous = anonKey ? createClient(url, anonKey, options) : null;
    const service = serviceKey ? createClient(url, serviceKey, options) : null;
    const userA = anonKey ? createClient(url, anonKey, options) : null;
    const userB = anonKey ? createClient(url, anonKey, options) : null;
    const adminB = anonKey ? createClient(url, anonKey, options) : null;
    const testId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const password = `Discovery-${testId}-Aa1!`;
    const emails = [
      `discovery-a-${testId}@example.test`,
      `discovery-b-${testId}@example.test`,
      `discovery-admin-b-${testId}@example.test`,
    ] as const;
    let userAId: string;
    let userBId: string;
    let adminBId: string;
    const sourceIds: string[] = [];
    const candidateIds: string[] = [];
    const runIds: string[] = [];
    let fixtureCandidateId: string;
    let fixtureSourceId: string;

    function ready() {
      if (!anonymous || !service || !userA || !userB || !adminB) {
        throw new Error("source discovery integration environment is not ready");
      }
      return { anonymous, service, userA, userB, adminB };
    }

    async function addCatalogCandidate(
      suffix: string,
      sourceFeedUrl = `https://discovery-${suffix}-${testId}.example/feed`,
      candidateFeedUrl = sourceFeedUrl,
    ) {
      const { service: db } = ready();
      const { data: source, error: sourceError } = await db
        .from("sources")
        .insert({
          name: `Discovery ${suffix}`,
          feed_url: sourceFeedUrl,
          kind: "rss",
          language: "en",
          is_active: false,
        })
        .select("id")
        .single();
      if (sourceError) throw new Error(`creating discovery source failed: ${sourceError.message}`);
      sourceIds.push(source.id);

      const { data: candidate, error: candidateError } = await db
        .from("source_candidates")
        .insert({
          origin: "catalog",
          source_id: source.id,
          name: `Discovery ${suffix}`,
          feed_url: candidateFeedUrl,
          kind: "rss",
          language: "en",
          status: "pending",
        })
        .select("id")
        .single();
      if (candidateError) {
        throw new Error(`creating discovery candidate failed: ${candidateError.message}`);
      }
      candidateIds.push(candidate.id);
      return { sourceId: source.id, candidateId: candidate.id };
    }

    async function addInactiveSource(suffix: string) {
      const { service: db } = ready();
      const feedUrl = `https://discovery-${suffix}-${testId}.example/feed`;
      const { data: source, error } = await db
        .from("sources")
        .insert({
          name: `Discovery ${suffix}`,
          feed_url: feedUrl,
          kind: "rss",
          language: "en",
          is_active: false,
        })
        .select("id")
        .single();
      if (error) throw new Error(`creating inactive discovery source failed: ${error.message}`);
      sourceIds.push(source.id);
      return { id: source.id, feedUrl };
    }

    it("saves approved candidate descriptions without overwriting a concurrent change", async () => {
      const { service: db } = ready();
      const { sourceId, candidateId } = await addCatalogCandidate("description");
      expect(
        (
          await db
            .from("source_candidates")
            .update({ sample_titles: ["A science video"] })
            .eq("id", candidateId)
        ).error,
      ).toBeNull();
      expect(
        (
          await db.rpc("decide_source_candidate", {
            p_candidate_id: candidateId,
            p_decision: "approve",
          })
        ).data,
      ).toBe("approved");
      const realFetch = globalThis.fetch;
      let concurrentChange = false;
      const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        if (String(input) !== "https://api.openai.com/v1/responses") return realFetch(input, init);
        if (concurrentChange) {
          const result = await db
            .from("sources")
            .update({ description: "Newer edit." })
            .eq("id", sourceId);
          expect(result.error).toBeNull();
        }
        return Response.json({
          status: "completed",
          error: null,
          output: [
            {
              type: "message",
              status: "completed",
              content: [{ type: "output_text", text: "Science videos." }],
            },
          ],
        });
      });
      try {
        await describeApprovedCandidate(db, candidateId, "test-key");
        let result = await db
          .from("sources")
          .select("description,description_generated_at")
          .eq("id", sourceId)
          .single();
        expect(result.data).toMatchObject({
          description: "Science videos.",
          description_generated_at: expect.any(String),
        });
        expect(
          (await db.from("sources").update({ description: null }).eq("id", sourceId)).error,
        ).toBeNull();
        concurrentChange = true;
        await describeApprovedCandidate(db, candidateId, "test-key");
        result = await db
          .from("sources")
          .select("description,description_generated_at")
          .eq("id", sourceId)
          .single();
        expect(result.data?.description).toBe("Newer edit.");
      } finally {
        spy.mockRestore();
      }
    });

    it("limits web discovery separately and approves web candidates transactionally", async () => {
      const { service: db, userA: admin } = ready();
      const old = await db.from("llm_usage").insert({
        user_id: userAId,
        kind: "source_discovery",
        created_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
      });
      expect(old.error).toBeNull();
      const reservations = await Promise.all(
        Array.from({ length: 6 }, () =>
          admin.rpc("reserve_llm_call", { p_kind: "source_discovery" }),
        ),
      );
      expect(reservations.every((result) => !result.error)).toBe(true);
      expect(reservations.filter((result) => result.data === true)).toHaveLength(5);
      expect(reservations.filter((result) => result.data === false)).toHaveLength(1);
      expect((await admin.rpc("reserve_llm_call", { p_kind: "search" })).data).toBe(true);
      const feedUrl = `https://web-${testId}.example/feed`;
      const created = await db
        .from("source_candidates")
        .insert({
          origin: "web_search",
          name: "Web fixture",
          feed_url: feedUrl,
          site_url: `https://web-${testId}.example/`,
          kind: "rss",
          language: "en",
        })
        .select("id")
        .single();
      if (created.error || !created.data) throw new Error("creating web candidate failed");
      candidateIds.push(created.data.id);
      expect(
        (
          await admin.rpc("decide_source_candidate", {
            p_candidate_id: created.data.id,
            p_decision: "approve",
          })
        ).error,
      ).not.toBeNull();
      const decisions = await Promise.all(
        Array.from({ length: 2 }, () =>
          db.rpc("decide_source_candidate", {
            p_candidate_id: created.data.id,
            p_decision: "approve",
          }),
        ),
      );
      expect(decisions.map((result) => result.data).sort()).toEqual(["approved", "unchanged"]);
      const source = await db
        .from("sources")
        .select("id,is_active,kind")
        .eq("feed_url", feedUrl)
        .single();
      if (source.error || !source.data) throw new Error("approved source missing");
      sourceIds.push(source.data.id);
      expect(source.data).toMatchObject({ is_active: true, kind: "rss" });
      const conflict = await db
        .from("source_candidates")
        .insert({
          origin: "web_search",
          name: "Conflict",
          feed_url: `https://conflict-${testId}.example/feed`,
          kind: "rss",
          language: "en",
        })
        .select("id")
        .single();
      if (conflict.error || !conflict.data) throw new Error("creating conflict candidate failed");
      candidateIds.push(conflict.data.id);
      const conflictingSource = await db
        .from("sources")
        .insert({
          name: "Conflict",
          feed_url: `https://conflict-${testId}.example/feed`,
          kind: "rss",
          language: "en",
        })
        .select("id")
        .single();
      if (conflictingSource.error || !conflictingSource.data)
        throw new Error("creating conflicting source failed");
      sourceIds.push(conflictingSource.data.id);
      expect(
        (
          await db.rpc("decide_source_candidate", {
            p_candidate_id: conflict.data.id,
            p_decision: "approve",
          })
        ).data,
      ).toBe("already_known");
    });

    it("evaluates and stores a web feed and its AI reason", async () => {
      const { service: db } = ready();
      const feedUrl = `https://evaluate-${testId}.example/feed`;
      const result = await evaluateDiscoveryFeeds(
        db,
        [
          {
            feedUrl,
            name: "Web feed",
            siteUrl: "https://example.com",
            language: "en",
            kind: "rss",
            origin: "web_search",
            llmReason: "Relevant",
          },
        ],
        "test-key",
        userAId,
        { fetchBatch: async () => [{ status: "error", error: "test" }] },
      );
      expect(result).toMatchObject({ processed: 1, failed: 1 });
      const row = await db
        .from("source_candidates")
        .select("id,origin,llm_reason,status")
        .eq("feed_url", feedUrl)
        .single();
      if (row.error || !row.data) throw new Error("candidate missing");
      candidateIds.push(row.data.id);
      expect(row.data).toMatchObject({
        origin: "web_search",
        llm_reason: "Relevant",
        status: "failed",
      });
      const refreshed = await evaluateDiscoveryFeeds(
        db,
        [
          {
            feedUrl,
            name: "Web feed",
            siteUrl: "https://example.com",
            language: "en",
            kind: "rss",
            origin: "web_search",
            llmReason: "Updated",
          },
        ],
        "test-key",
        userAId,
        { fetchBatch: async () => [{ status: "error", error: "test" }] },
      );
      expect(refreshed.processed).toBe(1);
      const updated = await db
        .from("source_candidates")
        .select("id,llm_reason")
        .eq("feed_url", feedUrl)
        .single();
      expect(updated.data).toEqual({ id: row.data.id, llm_reason: "Updated" });
    });

    it("permits only the service role to create a manual candidate, with admin-only reads", async () => {
      const { service: db, userA: admin, userB: user, anonymous: anon } = ready();
      const row = {
        origin: "manual",
        name: "Manual fixture",
        feed_url: `https://manual-${testId}.example/feed`,
        kind: "rss",
        language: "en",
      };
      expect((await user.from("source_candidates").insert(row)).error).not.toBeNull();
      expect((await admin.from("source_candidates").insert(row)).error).not.toBeNull();
      expect((await anon.from("source_candidates").insert(row)).error).not.toBeNull();
      const created = await db.from("source_candidates").insert(row).select("id").single();
      if (created.error || !created.data) throw new Error("creating manual candidate failed");
      candidateIds.push(created.data.id);
      expect(
        (await admin.from("source_candidates").select("id").eq("id", created.data.id)).data,
      ).toHaveLength(1);
      expect(
        (await user.from("source_candidates").select("id").eq("id", created.data.id)).data,
      ).toHaveLength(0);
      expect(
        (await anon.from("source_candidates").select("id").eq("id", created.data.id)).error,
      ).not.toBeNull();
    });

    it("approves a manual candidate transactionally and rejects repeated or unauthorized decisions", async () => {
      const { service: db, userA: admin, userB: user } = ready();
      const feedUrl = `https://manual-approve-${testId}.example/feed`;
      const created = await db
        .from("source_candidates")
        .insert({
          origin: "manual",
          name: "Manual video",
          feed_url: feedUrl,
          kind: "youtube",
          language: "en",
        })
        .select("id")
        .single();
      if (created.error || !created.data) throw new Error("creating candidate failed");
      const id = created.data.id;
      candidateIds.push(id);
      expect(
        (await admin.rpc("decide_source_candidate", { p_candidate_id: id, p_decision: "approve" }))
          .error,
      ).not.toBeNull();
      expect(
        (await user.rpc("decide_source_candidate", { p_candidate_id: id, p_decision: "approve" }))
          .error,
      ).not.toBeNull();
      const decisions = await Promise.all([
        db.rpc("decide_source_candidate", { p_candidate_id: id, p_decision: "approve" }),
        db.rpc("decide_source_candidate", { p_candidate_id: id, p_decision: "approve" }),
      ]);
      expect(decisions.every((result) => !result.error)).toBe(true);
      expect(decisions.map((result) => result.data).sort()).toEqual(["approved", "unchanged"]);
      const source = await db
        .from("sources")
        .select("id,is_active,kind")
        .eq("feed_url", feedUrl)
        .single();
      if (source.error || !source.data) throw new Error("approved source missing");
      sourceIds.push(source.data.id);
      expect(source.data).toMatchObject({ is_active: true, kind: "youtube" });
      if (!serviceKey) throw new Error("service role key is required for ingestion query test");
      const ingestSources = await createIngestDb({
        NEXT_PUBLIC_SUPABASE_URL: url,
        SUPABASE_SERVICE_ROLE_KEY: serviceKey,
      }).listActiveSources();
      expect(ingestSources.some((item) => item.id === source.data.id)).toBe(true);
      expect(
        (await db.rpc("decide_source_candidate", { p_candidate_id: id, p_decision: "approve" }))
          .data,
      ).toBe("unchanged");
    });

    it("rejects manual candidates and leaves duplicates pending", async () => {
      const { service: db } = ready();
      const original = await addInactiveSource("manual-duplicate");
      for (const [suffix, feedUrl, decision, result] of [
        ["reject", `https://manual-reject-${testId}.example/feed`, "reject", "rejected"],
        ["duplicate", original.feedUrl, "approve", "already_known"],
      ] as const) {
        const created = await db
          .from("source_candidates")
          .insert({
            origin: "manual",
            name: suffix,
            feed_url: feedUrl,
            kind: "rss",
            language: "fi",
          })
          .select("id")
          .single();
        if (created.error || !created.data) throw new Error("creating candidate failed");
        candidateIds.push(created.data.id);
        expect(
          (
            await db.rpc("decide_source_candidate", {
              p_candidate_id: created.data.id,
              p_decision: decision,
            })
          ).data,
        ).toBe(result);
        const state = await db
          .from("source_candidates")
          .select("status")
          .eq("id", created.data.id)
          .single();
        expect(state.data?.status).toBe(decision === "reject" ? "rejected" : "pending");
      }
    });

    beforeAll(async () => {
      const { service: db, userA: clientA, userB: clientB, adminB: clientAdminB } = ready();
      const created = await Promise.all(
        emails.map((email) => db.auth.admin.createUser({ email, password, email_confirm: true })),
      );
      for (const [index, result] of created.entries()) {
        if (result.error) {
          throw new Error(`creating discovery test user failed: ${result.error.message}`);
        }
        if (index === 0) userAId = result.data.user.id;
        if (index === 1) userBId = result.data.user.id;
        if (index === 2) adminBId = result.data.user.id;
      }

      const signIns = await Promise.all([
        clientA.auth.signInWithPassword({ email: emails[0], password }),
        clientB.auth.signInWithPassword({ email: emails[1], password }),
        clientAdminB.auth.signInWithPassword({ email: emails[2], password }),
      ]);
      for (const result of signIns) {
        if (result.error) {
          throw new Error(`signing in discovery test user failed: ${result.error.message}`);
        }
      }

      const { error: adminError } = await db
        .from("admins")
        .insert([{ user_id: userAId }, { user_id: adminBId }]);
      if (adminError) throw new Error(`creating admin fixtures failed: ${adminError.message}`);

      const fixture = await addCatalogCandidate("visibility");
      fixtureCandidateId = fixture.candidateId;
      fixtureSourceId = fixture.sourceId;
    });

    afterAll(async () => {
      const { service: db } = ready();
      if (candidateIds.length > 0) {
        await db.from("source_candidates").delete().in("id", candidateIds);
      }
      if (sourceIds.length > 0) await db.from("sources").delete().in("id", sourceIds);
      if (runIds.length > 0) await db.from("source_discovery_runs").delete().in("id", runIds);
      if (userAId) await db.from("admins").delete().eq("user_id", userAId);
      if (adminBId) await db.from("admins").delete().eq("user_id", adminBId);
      for (const id of [userAId, userBId, adminBId]) {
        if (id) await db.auth.admin.deleteUser(id);
      }
    });

    it("enforces the admin and decision function security contracts", () => {
      if (!isLocalSupabaseProjectUrl(url)) {
        throw new Error("The function security test requires the local Supabase project.");
      }
      const query = `
        select
          (select not prosecdef and provolatile = 's' and proconfig = array['search_path=""']
            from pg_proc where oid = 'public.is_admin()'::regprocedure) as admin_attributes,
          has_function_privilege('authenticated', 'public.is_admin()', 'EXECUTE') as admin_authenticated,
          not has_function_privilege('anon', 'public.is_admin()', 'EXECUTE') as admin_anon_denied,
          (select not prosecdef and provolatile = 'v' and proconfig = array['search_path=""']
            from pg_proc where oid = 'public.decide_source_candidate(uuid,text)'::regprocedure) as decision_attributes,
          has_function_privilege('service_role', 'public.decide_source_candidate(uuid,text)', 'EXECUTE') as decision_service,
          not has_function_privilege('authenticated', 'public.decide_source_candidate(uuid,text)', 'EXECUTE') as decision_authenticated_denied,
          not has_function_privilege('anon', 'public.decide_source_candidate(uuid,text)', 'EXECUTE') as decision_anon_denied,
          (select bool_and(not exists (
            select 1 from aclexplode(coalesce(proacl, acldefault('f', proowner))) acl
            where acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
          )) from pg_proc where oid in (
            'public.is_admin()'::regprocedure,
            'public.decide_source_candidate(uuid,text)'::regprocedure
          )) as public_execute_denied
      `;
      const output = execFileSync(
        "supabase",
        ["db", "query", "--local", "--output-format", "json", query],
        { encoding: "utf8" },
      );
      const result = parseSupabaseQueryResult(output);
      expect(result.rows).toEqual([
        {
          admin_attributes: true,
          admin_authenticated: true,
          admin_anon_denied: true,
          decision_attributes: true,
          decision_service: true,
          decision_authenticated_denied: true,
          decision_anon_denied: true,
          public_execute_denied: true,
        },
      ]);
    });

    it("limits admins membership to each user's own row", async () => {
      const { userA: clientA, userB: clientB, adminB: clientAdminB } = ready();
      const [a, b, adminBMembership] = await Promise.all([
        clientA.from("admins").select("user_id"),
        clientB.from("admins").select("user_id"),
        clientAdminB.from("admins").select("user_id"),
      ]);
      expect(a.error).toBeNull();
      expect(a.data?.map((row) => row.user_id)).toEqual([userAId]);
      expect(b.error).toBeNull();
      expect(b.data).toEqual([]);
      expect(adminBMembership.error).toBeNull();
      expect(adminBMembership.data?.map((row) => row.user_id)).toEqual([adminBId]);
    });

    it("exposes candidates and runs only to admins", async () => {
      const { userA: clientA, userB: clientB, service: db } = ready();
      const run = await db
        .from("source_discovery_runs")
        .insert({
          kind: "catalog",
          lease_expires_at: new Date(Date.now() + 60_000).toISOString(),
        })
        .select("id")
        .single();
      if (run.error) throw new Error(`creating discovery run failed: ${run.error.message}`);
      const runId = run.data.id;
      runIds.push(runId);

      const [adminCandidates, userCandidates, adminRuns, userRuns] = await Promise.all([
        clientA.from("source_candidates").select("id"),
        clientB.from("source_candidates").select("id"),
        clientA.from("source_discovery_runs").select("id").eq("id", runId),
        clientB.from("source_discovery_runs").select("id").eq("id", runId),
      ]);
      expect(adminCandidates.error).toBeNull();
      expect(adminCandidates.data?.some((row) => row.id === fixtureCandidateId)).toBe(true);
      expect(userCandidates.error).toBeNull();
      expect(userCandidates.data).toEqual([]);
      expect(adminRuns.error).toBeNull();
      expect(adminRuns.data?.map((row) => row.id)).toEqual([runId]);
      expect(userRuns.error).toBeNull();
      expect(userRuns.data).toEqual([]);

      await db.from("source_discovery_runs").delete().eq("id", runId);
    });

    it("restricts duplicate-URL lookup to the service role", async () => {
      const { service: db, userA: admin } = ready();
      const { data, error } = await db.rpc("find_existing_content_item_urls", {
        p_urls: [`https://duplicate-check-${testId}.example/item`],
      });
      expect(error).toBeNull();
      expect(data).toEqual([]);

      const { error: userError } = await admin.rpc("find_existing_content_item_urls", {
        p_urls: [`https://duplicate-check-${testId}.example/item`],
      });
      expect(userError?.code).toBe("42501");
    });

    it("denies anonymous reads and client writes on all discovery tables", async () => {
      const { anonymous: anon, userA: admin, service: db } = ready();
      const { data: run, error: runError } = await db
        .from("source_discovery_runs")
        .insert({ kind: "catalog", lease_expires_at: new Date().toISOString() })
        .select("id")
        .single();
      if (runError) throw new Error(`creating run fixture failed: ${runError.message}`);
      const anonymousReads = await Promise.all([
        anon.from("admins").select("*"),
        anon.from("source_candidates").select("*"),
        anon.from("source_discovery_runs").select("*"),
      ]);
      expect(anonymousReads.map((result) => result.error?.code)).toEqual([
        "42501",
        "42501",
        "42501",
      ]);

      for (const client of [admin, anon]) {
        const writeResults = await Promise.all([
          client.from("admins").insert({ user_id: userBId }),
          client.from("admins").update({ user_id: userBId }).eq("user_id", userAId),
          client.from("admins").delete().eq("user_id", userAId),
          client.from("source_candidates").insert({
            origin: "catalog",
            source_id: fixtureSourceId,
            name: "Forbidden",
            feed_url: `https://forbidden-${testId}.example/feed`,
            kind: "rss",
            language: "en",
          }),
          client
            .from("source_candidates")
            .update({ status: "failed" })
            .eq("id", fixtureCandidateId),
          client.from("source_candidates").delete().eq("id", fixtureCandidateId),
          client
            .from("source_discovery_runs")
            .insert({ kind: "catalog", lease_expires_at: new Date().toISOString() }),
          client.from("source_discovery_runs").update({ status: "completed" }).eq("id", run.id),
          client.from("source_discovery_runs").delete().eq("id", run.id),
        ]);
        expect(writeResults.map((result) => result.error?.code)).toEqual(
          new Array(writeResults.length).fill("42501"),
        );
      }
      await db.from("source_discovery_runs").delete().eq("id", run.id);

      const { error: anonDecisionError } = await anon.rpc("decide_source_candidate", {
        p_candidate_id: fixtureCandidateId,
        p_decision: "reject",
      });
      const { error: userDecisionError } = await admin.rpc("decide_source_candidate", {
        p_candidate_id: fixtureCandidateId,
        p_decision: "reject",
      });
      expect(anonDecisionError?.code).toBe("42501");
      expect(userDecisionError?.code).toBe("42501");

      const { data: adminCheck, error: adminCheckError } = await admin.rpc("is_admin");
      const { error: anonCheckError } = await anon.rpc("is_admin");
      expect(adminCheckError).toBeNull();
      expect(adminCheck).toBe(true);
      expect(anonCheckError?.code).toBe("42501");
    });

    it("reads beyond the local PostgREST 1,000-row limit", async () => {
      if (!isLocalSupabaseProjectUrl(url)) {
        throw new Error("The pagination test requires the local Supabase project.");
      }
      const { service: db } = ready();
      const source = await addInactiveSource("pagination");
      const expectedUrls = Array.from(
        { length: 1_001 },
        (_, index) =>
          `https://discovery-pagination-${testId}.example/${String(index).padStart(4, "0")}`,
      );
      const items = expectedUrls.map((itemUrl) => ({
        source_id: source.id,
        type: "article",
        url: itemUrl,
        title: "Pagination fixture",
        language: "en",
        published_at: new Date().toISOString(),
      }));

      let cleanupError: string | null = null;
      try {
        for (let offset = 0; offset < items.length; offset += 500) {
          const { error } = await db
            .from("content_items")
            .insert(items.slice(offset, offset + 500));
          if (error) throw new Error(`creating pagination fixtures failed: ${error.message}`);
        }

        const firstPage = await db
          .from("content_items")
          .select("url")
          .eq("source_id", source.id)
          .order("url");
        expect(firstPage.error).toBeNull();
        expect(firstPage.data).toHaveLength(1_000);

        const rows = await readPages(
          (from, to) =>
            db
              .from("content_items")
              .select("url")
              .eq("source_id", source.id)
              .order("url")
              .range(from, to),
          "loading pagination fixtures",
        );
        expect(rows.map((row) => row.url)).toEqual(expectedUrls);
      } finally {
        const { error } = await db.from("content_items").delete().eq("source_id", source.id);
        if (error) {
          cleanupError = error.message;
          console.error(`cleaning pagination fixtures failed: ${error.message}`);
        }
      }
      expect(cleanupError).toBeNull();
    });

    it("rejects, activates, and safely reports stale catalog decisions", async () => {
      const { service: db } = ready();
      const rejected = await addCatalogCandidate("rejected");
      const approved = await addCatalogCandidate(
        "approved",
        `HTTPS://Discovery-Approved-${testId}.example:443/feed?x=1#old`,
        `https://discovery-approved-${testId}.example/feed?x=1`,
      );
      const stale = await addCatalogCandidate(
        "stale",
        `https://discovery-stale-${testId}.example/feed`,
        `https://different-${testId}.example/feed`,
      );

      const decisions = await Promise.all([
        db.rpc("decide_source_candidate", {
          p_candidate_id: rejected.candidateId,
          p_decision: "reject",
        }),
        db.rpc("decide_source_candidate", {
          p_candidate_id: approved.candidateId,
          p_decision: "approve",
        }),
        db.rpc("decide_source_candidate", {
          p_candidate_id: stale.candidateId,
          p_decision: "approve",
        }),
      ]);
      expect(decisions.map((result) => result.data)).toEqual(["rejected", "approved", "stale"]);
      expect(decisions.every((result) => result.error === null)).toBe(true);

      const { data: source, error: sourceError } = await db
        .from("sources")
        .select("is_active")
        .eq("id", approved.sourceId)
        .single();
      const { data: staleCandidate } = await db
        .from("source_candidates")
        .select("status")
        .eq("id", stale.candidateId)
        .single();
      expect(sourceError).toBeNull();
      expect(source?.is_active).toBe(true);
      expect(staleCandidate?.status).toBe("pending");

      if (!serviceKey) throw new Error("service role key is required for ingestion query test");
      const activeIngestionSources = await createIngestDb({
        NEXT_PUBLIC_SUPABASE_URL: url,
        SUPABASE_SERVICE_ROLE_KEY: serviceKey,
      }).listActiveSources();
      expect(activeIngestionSources.some((source) => source.id === approved.sourceId)).toBe(true);
      expect(activeIngestionSources.some((source) => source.id === rejected.sourceId)).toBe(false);

      const { userA: admin } = ready();
      const { data: sourcePageRows, error: sourcePageError } = await admin
        .from("sources")
        .select("id,name,language,kind,description")
        .eq("is_active", true)
        .in("id", [approved.sourceId, rejected.sourceId]);
      expect(sourcePageError).toBeNull();
      expect(sourcePageRows?.map((row) => row.id)).toEqual([approved.sourceId]);

      const [same, opposite] = await Promise.all([
        db.rpc("decide_source_candidate", {
          p_candidate_id: rejected.candidateId,
          p_decision: "reject",
        }),
        db.rpc("decide_source_candidate", {
          p_candidate_id: rejected.candidateId,
          p_decision: "approve",
        }),
      ]);
      expect(same.error).toBeNull();
      expect(opposite.error).toBeNull();
      expect([same.data, opposite.data].sort()).toEqual(["already_decided", "unchanged"]);
    });

    it("does not rescan or approve a deliberately deactivated catalog source", async () => {
      const { service: db } = ready();
      const { candidateId, sourceId } = await addCatalogCandidate("disabled");
      expect(
        (
          await db
            .from("sources")
            .update({ deactivated_at: new Date().toISOString() })
            .eq("id", sourceId)
        ).error,
      ).toBeNull();
      const scanWrite = await db
        .from("source_candidates")
        .update({ failure: "late" })
        .eq("id", candidateId);
      expect(scanWrite.error).toBeTruthy();
      const decision = await db.rpc("decide_source_candidate", {
        p_candidate_id: candidateId,
        p_decision: "approve",
      });
      expect(decision.error).toBeNull();
      expect(decision.data).toBe("stale");
    });

    it("permanently removes source items, user records and candidate, and permits re-adding", async () => {
      const { service: db, anonymous: anon, userA: admin, userB: user } = ready();
      const { candidateId, sourceId } = await addCatalogCandidate("remove");
      const source = await db.from("sources").select("feed_url").eq("id", sourceId).single();
      if (!source.data) throw new Error("Missing fixture source");
      const item = await db
        .from("content_items")
        .insert({
          source_id: sourceId,
          type: "article",
          url: `https://remove.example/${testId}`,
          title: "Removed article",
          language: "en",
          published_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (item.error || !item.data) throw new Error(item.error?.message ?? "Missing fixture item");
      const itemId = item.data.id;
      expect(
        (
          await db
            .from("feedback")
            .insert({ user_id: userBId, item_id: itemId, kind: "like", via: "button" })
        ).error,
      ).toBeNull();
      expect(
        (await db.from("item_clicks").insert({ user_id: userBId, item_id: itemId })).error,
      ).toBeNull();
      expect(
        (
          await db.from("feedback_events").insert({
            user_id: userBId,
            item_id: itemId,
            action: "set",
            kind: "like",
            via: "button",
          })
        ).error,
      ).toBeNull();
      expect(
        (
          await db.from("feed_served").insert({
            user_id: userBId,
            item_id: itemId,
            representative_id: itemId,
            page_id: crypto.randomUUID(),
            card_position: 1,
            reason: "test",
            served_at: new Date().toISOString(),
          })
        ).error,
      ).toBeNull();
      expect(
        (await db.from("hidden_sources").insert({ user_id: userBId, source_id: sourceId })).error,
      ).toBeNull();
      for (const client of [anon, user, admin])
        expect((await client.rpc("remove_source", { p_source_id: sourceId })).error).toBeTruthy();
      const removal = await db.rpc("remove_source", { p_source_id: sourceId });
      expect(removal.error).toBeNull();
      expect(removal.data).toBe(true);
      for (const [table, column, value] of [
        ["sources", "id", sourceId],
        ["content_items", "id", itemId],
        ["feedback", "item_id", itemId],
        ["item_clicks", "item_id", itemId],
        ["feedback_events", "item_id", itemId],
        ["feed_served", "item_id", itemId],
        ["hidden_sources", "source_id", sourceId],
        ["source_candidates", "id", candidateId],
      ] as const) {
        const remaining = await db.from(table).select("*").eq(column, value);
        expect(remaining.error).toBeNull();
        expect(remaining.data).toEqual([]);
      }
      const replacement = await db
        .from("sources")
        .insert({ name: "Re-added", feed_url: source.data.feed_url, kind: "rss", language: "en" })
        .select("id")
        .single();
      expect(replacement.error).toBeNull();
      if (replacement.data) sourceIds.push(replacement.data.id);
    });

    it("rolls back all deletion steps if removing the source fails", async () => {
      const { service: db } = ready();
      const { sourceId, candidateId } = await addCatalogCandidate("remove-rollback");
      const item = await db
        .from("content_items")
        .insert({
          source_id: sourceId,
          type: "article",
          url: `https://rollback.example/${testId}`,
          title: "Retained",
          language: "en",
          published_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (!item.data || item.error) throw new Error(item.error?.message ?? "Missing fixture item");
      const itemId = item.data.id;
      expect(
        (
          await db
            .from("feedback")
            .insert({ user_id: userBId, item_id: itemId, kind: "like", via: "button" })
        ).error,
      ).toBeNull();
      const sql = `do $test$ begin begin
        execute $sql$ create function pg_temp.fail_source_delete() returns trigger language plpgsql as $trigger$ begin raise exception 'test failure' using errcode = 'P0123'; end $trigger$ $sql$;
        execute $sql$ create trigger test_fail_source_delete before delete on public.sources for each row when (old.id = '${sourceId}'::uuid) execute function pg_temp.fail_source_delete() $sql$;
        begin perform public.remove_source('${sourceId}'::uuid); raise exception 'Unexpected success'; exception when sqlstate 'P0123' then null; end;
        if not exists (select 1 from public.sources where id = '${sourceId}'::uuid) or not exists (select 1 from public.content_items where id = '${itemId}'::uuid) or not exists (select 1 from public.feedback where item_id = '${itemId}'::uuid) or not exists (select 1 from public.source_candidates where id = '${candidateId}'::uuid) then raise exception 'Deletion did not roll back'; end if;
        raise exception 'Remove temporary trigger' using errcode = 'P0124'; exception when sqlstate 'P0124' then null; end; end $test$;`;
      execFileSync("supabase", ["db", "query", "--local", "--output-format", "json", sql], {
        stdio: "inherit",
      });
      await db.from("feedback").delete().eq("item_id", itemId);
      await db.from("content_items").delete().eq("id", itemId);
    });

    it("serializes removal against a racing ingestion", async () => {
      const { service: db } = ready();
      const { sourceId } = await addCatalogCandidate("remove-race");
      const [removed, inserted] = await Promise.all([
        db.rpc("remove_source", { p_source_id: sourceId }),
        db.from("content_items").insert({
          source_id: sourceId,
          type: "article",
          url: `https://race.example/${testId}`,
          title: "Concurrent item",
          language: "en",
          published_at: new Date().toISOString(),
        }),
      ]);
      expect(removed.error).toBeNull();
      expect(removed.data).toBe(true);
      if (inserted.error) expect(inserted.error.code).toBe("23503");
      expect((await db.from("content_items").select("id").eq("source_id", sourceId)).data).toEqual(
        [],
      );
    });

    it("rolls back source activation when approving the candidate fails", async () => {
      if (!isLocalSupabaseProjectUrl(url)) {
        throw new Error("The rollback test requires the local Supabase project.");
      }
      const { service: db } = ready();
      const { candidateId, sourceId } = await addCatalogCandidate("rollback");

      const query = `
        do $test$
        begin
          begin
            execute $sql$
              create function pg_temp.fail_candidate_approval() returns trigger
              language plpgsql as $trigger$
              begin
                if not exists (
                  select 1 from public.sources where id = new.source_id and is_active
                ) then
                  raise exception 'Source was not activated before candidate update';
                end if;
                raise exception 'Forced candidate update failure' using errcode = 'P0123';
              end;
              $trigger$
            $sql$;
            execute $sql$
              create trigger test_fail_candidate_approval
                before update on public.source_candidates
                for each row
                when (new.id = '${candidateId}'::uuid and new.status = 'approved')
                execute function pg_temp.fail_candidate_approval()
            $sql$;
            set local role service_role;
            begin
              perform public.decide_source_candidate('${candidateId}'::uuid, 'approve');
              raise exception 'Candidate approval unexpectedly succeeded';
            exception when sqlstate 'P0123' then
              null;
            end;
            if not exists (
              select 1 from public.sources where id = '${sourceId}'::uuid and not is_active
            ) or not exists (
              select 1 from public.source_candidates
              where id = '${candidateId}'::uuid and status = 'pending' and decided_at is null
            ) then
              raise exception 'Failed approval did not roll back both rows';
            end if;
            reset role;
            raise exception 'Remove temporary trigger' using errcode = 'P0124';
          exception when sqlstate 'P0124' then
            null;
          end;
        end;
        $test$;
      `;
      execFileSync("supabase", ["db", "query", "--local", "--output-format", "json", query], {
        stdio: "inherit",
      });

      const [source, candidate] = await Promise.all([
        db.from("sources").select("is_active").eq("id", sourceId).single(),
        db.from("source_candidates").select("status,decided_at").eq("id", candidateId).single(),
      ]);
      expect(source.error).toBeNull();
      expect(candidate.error).toBeNull();
      expect(source.data).toEqual({ is_active: false });
      expect(candidate.data).toEqual({ status: "pending", decided_at: null });
    });

    it("serializes concurrent opposing decisions into one terminal state", async () => {
      const { service: db } = ready();
      const { candidateId, sourceId } = await addCatalogCandidate("concurrent");
      const [approve, reject] = await Promise.all([
        db.rpc("decide_source_candidate", {
          p_candidate_id: candidateId,
          p_decision: "approve",
        }),
        db.rpc("decide_source_candidate", {
          p_candidate_id: candidateId,
          p_decision: "reject",
        }),
      ]);
      expect(approve.error).toBeNull();
      expect(reject.error).toBeNull();
      expect(
        [approve.data, reject.data].filter((value) => value === "approved" || value === "rejected"),
      ).toHaveLength(1);
      expect(
        [approve.data, reject.data].filter((value) => value === "already_decided"),
      ).toHaveLength(1);

      const [{ data: candidate }, { data: source }] = await Promise.all([
        db.from("source_candidates").select("status").eq("id", candidateId).single(),
        db.from("sources").select("is_active").eq("id", sourceId).single(),
      ]);
      expect(candidate?.status).toBe(approve.data === "approved" ? "approved" : "rejected");
      expect(source?.is_active).toBe(approve.data === "approved");
    });

    it("leases catalog scans, replaces expired leases, and expires old runs", async () => {
      const { service: db } = ready();
      const first = await db.rpc("start_source_discovery_run", { p_kind: "catalog" });
      expect(first.error).toBeNull();
      expect(typeof first.data).toBe("string");
      if (typeof first.data !== "string") throw new Error("first scan lease was not created");
      runIds.push(first.data);

      const overlapping = await db.rpc("start_source_discovery_run", { p_kind: "web_search" });
      expect(overlapping.error).toBeNull();
      expect(overlapping.data).toBeNull();
      let fetchedDuringOverlap = false;
      const overlappingScan = await scanInactiveCatalog(db, "test-key", userAId, {
        fetchBatch: async () => {
          fetchedDuringOverlap = true;
          return [];
        },
      });
      expect(overlappingScan.status).toBe("scan_running");
      expect(fetchedDuringOverlap).toBe(false);

      const { error: expireError } = await db
        .from("source_discovery_runs")
        .update({ lease_expires_at: new Date(Date.now() - 1_000).toISOString() })
        .eq("id", first.data);
      expect(expireError).toBeNull();
      const replacement = await db.rpc("start_source_discovery_run", { p_kind: "catalog" });
      expect(replacement.error).toBeNull();
      expect(typeof replacement.data).toBe("string");
      if (typeof replacement.data !== "string") {
        throw new Error("expired scan lease was not replaced");
      }
      runIds.push(replacement.data);

      const { data: expiredRun, error: expiredRunError } = await db
        .from("source_discovery_runs")
        .select("status,finished_at")
        .eq("id", first.data)
        .single();
      expect(expiredRunError).toBeNull();
      expect(expiredRun).toMatchObject({ status: "failed" });
      expect(expiredRun?.finished_at).not.toBeNull();
      const { error: finishError } = await db
        .from("source_discovery_runs")
        .update({ status: "completed", finished_at: new Date().toISOString() })
        .eq("id", replacement.data);
      expect(finishError).toBeNull();
    });

    it("scans fixture feeds, refreshes pending and failed rows, and stores no feed items", async () => {
      const { service: db } = ready();
      const firstSource = await addInactiveSource("scan-a");
      const secondSource = await addInactiveSource("scan-b");
      const urls = Array.from(
        { length: 3 },
        (_, index) => `https://feed-item.example/${testId}/${index}`,
      );
      const xml = `<rss version="2.0"><channel><title>Fixture</title>${urls
        .map(
          (itemUrl, index) =>
            `<item><title>Fixture ${index}</title><link>${itemUrl}</link><description>Fixture summary ${index}</description><pubDate>${new Date(Date.now() - index * 1_000).toUTCString()}</pubDate></item>`,
        )
        .join("")}</channel></rss>`;
      let pass = 0;
      const fetchBatch: NonNullable<Parameters<typeof scanInactiveCatalog>[3]>["fetchBatch"] =
        async (feeds) => {
          pass += 1;
          return feeds.map(({ feedUrl }) => {
            if (pass === 1 && feedUrl === firstSource.feedUrl) {
              return {
                status: "ok",
                body: xml,
                contentType: "application/rss+xml",
              };
            }
            if (pass === 1 || (pass === 2 && feedUrl === firstSource.feedUrl)) {
              return { status: "error", error: "fixture fetch failure" };
            }
            return {
              status: "ok",
              body: xml,
              contentType: "application/rss+xml",
            };
          });
        };
      const embeddingRequest: NonNullable<
        Parameters<typeof scanInactiveCatalog>[3]
      >["embeddingRequest"] = async (items) => items.map(() => Array<number>(512).fill(1));
      const options = {
        sourceIds: [firstSource.id, secondSource.id],
        fetchBatch,
        embeddingRequest,
      };
      const trackLatestRun = async () => {
        const { data: run, error } = await db
          .from("source_discovery_runs")
          .select("id")
          .order("started_at", { ascending: false })
          .limit(1)
          .single();
        if (error) throw new Error(`tracking source discovery run failed: ${error.message}`);
        runIds.push(run.id);
      };

      const firstScan = await scanInactiveCatalog(db, "test-key", userAId, options);
      await trackLatestRun();
      expect(firstScan).toMatchObject({ status: "completed", processed: 2, failed: 1 });
      const { data: initialCandidates, error: initialError } = await db
        .from("source_candidates")
        .select("*")
        .in("source_id", [firstSource.id, secondSource.id]);
      expect(initialError).toBeNull();
      const initialBySource = new Map(
        (initialCandidates ?? []).map((candidate) => [candidate.source_id, candidate]),
      );
      expect(initialBySource.get(firstSource.id)).toMatchObject({
        status: "pending",
        item_count: 3,
        items_per_day: 0.1,
      });
      expect(initialBySource.get(secondSource.id)).toMatchObject({
        status: "failed",
        failure: "fetch_failed",
        relevance: "not_scored",
        mean_match_share: null,
      });
      const candidateFields = Object.keys(initialBySource.get(firstSource.id) ?? {});
      expect(candidateFields).not.toContain("user_id");
      expect(candidateFields).not.toContain("matched_user_count");

      const { data: insertedItems, error: insertedItemsError } = await db
        .from("content_items")
        .select("id")
        .in("url", urls);
      expect(insertedItemsError).toBeNull();
      expect(insertedItems).toEqual([]);

      const secondScan = await scanInactiveCatalog(db, "test-key", userAId, options);
      await trackLatestRun();
      expect(secondScan).toMatchObject({ status: "completed", processed: 2, failed: 1 });
      const { data: rescanned, error: rescannedError } = await db
        .from("source_candidates")
        .select("id,source_id,status,failure,item_count")
        .in("source_id", [firstSource.id, secondSource.id]);
      expect(rescannedError).toBeNull();
      const rescannedBySource = new Map(
        (rescanned ?? []).map((candidate) => [candidate.source_id, candidate]),
      );
      expect(rescannedBySource.get(firstSource.id)).toMatchObject({
        status: "failed",
        failure: "fetch_failed",
        item_count: null,
      });
      expect(rescannedBySource.get(secondSource.id)).toMatchObject({
        status: "pending",
        failure: null,
        item_count: 3,
      });
      const secondCandidateId = rescannedBySource.get(secondSource.id)?.id;
      if (typeof secondCandidateId !== "string")
        throw new Error("pending candidate was not stored");
      candidateIds.push(secondCandidateId);
      const decision = await db.rpc("decide_source_candidate", {
        p_candidate_id: secondCandidateId,
        p_decision: "reject",
      });
      expect(decision.data).toBe("rejected");

      const deadlineScan = await scanInactiveCatalog(db, "test-key", userAId, {
        ...options,
        deadlineMs: 0,
      });
      await trackLatestRun();
      expect(deadlineScan).toMatchObject({ status: "partial", processed: 0 });
      const { data: afterDeadline, error: afterDeadlineError } = await db
        .from("source_candidates")
        .select("source_id,status")
        .in("source_id", [firstSource.id, secondSource.id]);
      expect(afterDeadlineError).toBeNull();
      expect(
        new Map((afterDeadline ?? []).map((candidate) => [candidate.source_id, candidate.status])),
      ).toEqual(
        new Map([
          [firstSource.id, "failed"],
          [secondSource.id, "rejected"],
        ]),
      );

      const thirdScan = await scanInactiveCatalog(db, "test-key", userAId, {
        ...options,
        fetchBatch: async (feeds) =>
          feeds.map(() => ({
            status: "ok",
            body: xml,
            contentType: "application/rss+xml",
          })),
      });
      await trackLatestRun();
      expect(thirdScan).toMatchObject({ status: "completed", processed: 1, failed: 0 });
      const { data: terminalCandidate, error: terminalError } = await db
        .from("source_candidates")
        .select("status")
        .eq("id", secondCandidateId)
        .single();
      expect(terminalError).toBeNull();
      expect(terminalCandidate?.status).toBe("rejected");
    });
  },
);
