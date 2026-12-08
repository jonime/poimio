/** Integration coverage for onboarding signals and saving a topic into the feed. */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseSupabaseQueryResult } from "../test/supabase-query-result.ts";
import {
  type OnboardingServiceClient,
  type OnboardingUserClient,
  onboardingPreferenceId,
  saveOnboardingTopicsForUser,
} from "./onboarding.ts";
import { onboardingCatalog } from "./onboarding-catalog.ts";

const enabled = process.env.SUPABASE_INTEGRATION === "1";
const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const activeModel = "text-embedding-3-small@512";
const options = {
  auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
};
const zeroVector = `[${Array.from({ length: 512 }, () => 0).join(",")}]`;

function unavailableClient(): SupabaseClient {
  return new Proxy({} as SupabaseClient, {
    get() {
      throw new Error("Local integration credentials are unavailable.");
    },
  });
}

describe.skipIf(!enabled || anonKey == null || serviceKey == null)(
  "onboarding signal and topic save",
  () => {
    const service = serviceKey ? createClient(url, serviceKey, options) : unavailableClient();
    const userA = anonKey ? createClient(url, anonKey, options) : unavailableClient();
    const userB = anonKey ? createClient(url, anonKey, options) : unavailableClient();
    const suffix = randomUUID();
    const password = `Onboarding-test-${randomUUID()}Aa1!`;
    let userAId = "";
    let userBId = "";
    let sourceId = "";
    const itemIds: string[] = [];
    let createdMeans = false;

    async function item(input: {
      title: string;
      language?: "fi" | "en";
      model?: string;
      embedding?: string | null;
      summary?: string | null;
      enrichment?: string;
      publishedAt?: string;
    }): Promise<string> {
      const completed = (input.enrichment ?? "completed") === "completed";
      const inserted = await service
        .from("content_items")
        .insert({
          source_id: sourceId,
          type: "article",
          url: `https://onboarding-test.example/${suffix}/${input.title}`,
          title: input.title,
          summary: completed
            ? input.summary === undefined
              ? "Onboarding fixture summary."
              : input.summary
            : null,
          summary_origin: completed ? "feed" : null,
          enrichment_status: input.enrichment ?? "completed",
          language: input.language ?? "en",
          published_at: input.publishedAt ?? new Date().toISOString(),
          embedding: completed
            ? input.embedding === undefined
              ? zeroVector
              : input.embedding
            : null,
          embedding_model: completed ? (input.model ?? activeModel) : null,
        })
        .select("id")
        .single();
      if (inserted.error || !inserted.data) {
        throw new Error(
          `Creating ${input.title} failed: ${inserted.error?.message ?? "missing row"}`,
        );
      }
      itemIds.push(inserted.data.id);
      return inserted.data.id;
    }

    async function signal(client: SupabaseClient): Promise<boolean> {
      const result = await client.rpc("has_positive_signal");
      if (result.error) throw new Error(result.error.message);
      return result.data === true;
    }

    beforeAll(async () => {
      const [createdA, createdB] = await Promise.all([
        service.auth.admin.createUser({
          email: `onboarding-a-${suffix}@example.test`,
          password,
          email_confirm: true,
        }),
        service.auth.admin.createUser({
          email: `onboarding-b-${suffix}@example.test`,
          password,
          email_confirm: true,
        }),
      ]);
      if (createdA.error || !createdA.data.user)
        throw new Error(createdA.error?.message ?? "user A");
      if (createdB.error || !createdB.data.user)
        throw new Error(createdB.error?.message ?? "user B");
      userAId = createdA.data.user.id;
      userBId = createdB.data.user.id;
      const [signedA, signedB] = await Promise.all([
        userA.auth.signInWithPassword({ email: `onboarding-a-${suffix}@example.test`, password }),
        userB.auth.signInWithPassword({ email: `onboarding-b-${suffix}@example.test`, password }),
      ]);
      if (signedA.error) throw new Error(signedA.error.message);
      if (signedB.error) throw new Error(signedB.error.message);

      const existingMeans = await service
        .from("embedding_language_means")
        .select("language")
        .eq("embedding_model", activeModel);
      if (existingMeans.error) throw new Error(existingMeans.error.message);
      if ((existingMeans.data ?? []).length < 2) {
        const insertedMeans = await service.from("embedding_language_means").upsert([
          { embedding_model: activeModel, language: "fi", mean: zeroVector, item_count: 50 },
          { embedding_model: activeModel, language: "en", mean: zeroVector, item_count: 50 },
        ]);
        if (insertedMeans.error) throw new Error(insertedMeans.error.message);
        createdMeans = true;
      }

      const source = await service
        .from("sources")
        .insert({
          name: `Onboarding ${suffix}`,
          feed_url: `https://onboarding-test.example/${suffix}/feed`,
          kind: "rss",
          language: "en",
          is_active: true,
        })
        .select("id")
        .single();
      if (source.error || !source.data) throw new Error(source.error?.message ?? "source");
      sourceId = source.data.id;
    });

    afterAll(async () => {
      if (itemIds.length > 0) {
        const feedback = await service.from("feedback").delete().in("item_id", itemIds);
        if (feedback.error) throw new Error(feedback.error.message);
        const items = await service.from("content_items").delete().in("id", itemIds);
        if (items.error) throw new Error(items.error.message);
      }
      if (sourceId) {
        const source = await service.from("sources").delete().eq("id", sourceId);
        if (source.error) throw new Error(source.error.message);
      }
      if (createdMeans) {
        const means = await service
          .from("embedding_language_means")
          .delete()
          .eq("embedding_model", activeModel);
        if (means.error) throw new Error(means.error.message);
      }
      if (userAId) await service.auth.admin.deleteUser(userAId);
      if (userBId) await service.auth.admin.deleteUser(userBId);
    });

    it("matches the scorer's positive-signal rule and grants", async () => {
      expect(await signal(userA)).toBe(false);

      const clicked = await item({ title: "clicked" });
      const click = await service
        .from("item_clicks")
        .insert({ user_id: userAId, item_id: clicked });
      expect(click.error).toBeNull();
      expect(await signal(userA)).toBe(false);

      const stale = await item({ title: "stale", model: "stale-model" });
      const staleLike = await service.from("feedback").insert({
        user_id: userAId,
        item_id: stale,
        kind: "like",
        via: "button",
      });
      expect(staleLike.error).toBeNull();
      expect(await signal(userA)).toBe(false);

      const removedMean = await service
        .from("embedding_language_means")
        .delete()
        .eq("embedding_model", activeModel)
        .eq("language", "en")
        .select("mean,item_count")
        .single();
      expect(removedMean.error).toBeNull();
      let missingMeanId: string | null = null;
      let restoreError: string | null = null;
      try {
        missingMeanId = await item({ title: "missing-mean", language: "en" });
        await service.from("feedback").insert({
          user_id: userAId,
          item_id: missingMeanId,
          kind: "like",
          via: "button",
        });
        expect(await signal(userA)).toBe(false);
      } finally {
        if (missingMeanId) {
          const removedLike = await service.from("feedback").delete().eq("item_id", missingMeanId);
          restoreError = removedLike.error?.message ?? restoreError;
        }
        const restoredMean = await service.from("embedding_language_means").insert({
          embedding_model: activeModel,
          language: "en",
          mean: removedMean.data?.mean ?? zeroVector,
          item_count: removedMean.data?.item_count ?? 50,
        });
        restoreError = restoredMean.error?.message ?? restoreError;
      }
      expect(restoreError).toBeNull();

      const incomplete = await item({ title: "incomplete", enrichment: "pending" });
      await service.from("feedback").insert({
        user_id: userAId,
        item_id: incomplete,
        kind: "like",
        via: "button",
      });
      expect(await signal(userA)).toBe(false);

      const less = await service.from("feed_preferences").insert({
        user_id: userAId,
        label: "Less only",
        direction: "less",
        description_fi: "Yksi lause suomeksi.",
        description_en: "One sentence in English.",
        embedding_fi: zeroVector,
        embedding_en: zeroVector,
        embedding_model: activeModel,
      });
      expect(less.error).toBeNull();
      expect(await signal(userA)).toBe(false);

      const ineligibleMore = await service.from("feed_preferences").insert({
        user_id: userAId,
        label: "Stale more",
        direction: "more",
        description_fi: "Yksi lause suomeksi.",
        description_en: "One sentence in English.",
        embedding_fi: zeroVector,
        embedding_en: zeroVector,
        embedding_model: "stale-model",
      });
      expect(ineligibleMore.error).toBeNull();
      expect(await signal(userA)).toBe(false);

      const oldLike = await item({
        title: "old-like",
        publishedAt: new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString(),
      });
      await service.from("feedback").insert({
        user_id: userBId,
        item_id: oldLike,
        kind: "like",
        via: "button",
      });
      expect(await signal(userA)).toBe(false);
      expect(await signal(userB)).toBe(true);
    });

    it("is stable, invoker, and executable by authenticated only", () => {
      const output = parseSupabaseQueryResult(
        execFileSync(
          "supabase",
          [
            "db",
            "query",
            "--local",
            "--output-format",
            "json",
            `select
            not prosecdef as invoker,
            provolatile = 's' as stable,
            pronargs = 0 as no_arguments,
            proconfig = array['search_path=""'] as empty_search_path,
            has_function_privilege('authenticated', 'public.has_positive_signal()', 'EXECUTE') as authenticated,
            not has_function_privilege('anon', 'public.has_positive_signal()', 'EXECUTE') as anon_denied,
            not has_function_privilege('service_role', 'public.has_positive_signal()', 'EXECUTE') as service_denied
          from pg_proc
          where oid = 'public.has_positive_signal()'::regprocedure`,
          ],
          { encoding: "utf8" },
        ),
      );
      expect(output.rows[0]).toEqual({
        invoker: true,
        stable: true,
        no_arguments: true,
        empty_search_path: true,
        authenticated: true,
        anon_denied: true,
        service_denied: true,
      });
    });

    it("saves a topic as an eligible more preference that personalizes the feed", async () => {
      const topic = onboardingCatalog().topics.find((entry) => entry.id === "cybersecurity");
      if (topic === undefined) throw new Error("missing cybersecurity topic");
      const saved = await saveOnboardingTopicsForUser({
        topicIds: [topic.id],
        userClient: userA as unknown as OnboardingUserClient,
        createServiceClient: () => service as unknown as OnboardingServiceClient,
      });
      expect(saved).toEqual({ ok: true, saved: 1 });
      expect(await signal(userA)).toBe(true);

      const topicVector = `[${topic.embedding_en.join(",")}]`;
      const article = await item({ title: "topic-match", embedding: topicVector });
      const occupied = new Set(itemIds);
      for (let offset = 0; ; offset += 500) {
        const page = await service
          .from("content_items")
          .select("id")
          .range(offset, offset + 499);
        if (page.error) throw new Error(page.error.message);
        const hidden = (page.data ?? []).filter((row) => !occupied.has(row.id));
        if (hidden.length > 0) {
          const seen = await service.from("feedback").insert(
            hidden.map((row) => ({
              user_id: userAId,
              item_id: row.id,
              kind: "seen",
              via: "button",
            })),
          );
          expect(seen.error).toBeNull();
        }
        if ((page.data ?? []).length < 500) break;
      }

      const feed = await userA.rpc("get_feed", { p_limit: 10 });
      expect(feed.error).toBeNull();
      const row = (
        feed.data as Array<{ id: string; reason: string; because_title: string | null }>
      ).find((entry) => entry.id === article);
      expect(row).toMatchObject({ reason: "preference", because_title: topic.label });
      const stored = await userA
        .from("feed_preferences")
        .select("id,direction,embedding_model")
        .eq("id", onboardingPreferenceId(userAId, topic.id))
        .single();
      expect(stored.data).toMatchObject({ direction: "more", embedding_model: activeModel });
    });
  },
);
