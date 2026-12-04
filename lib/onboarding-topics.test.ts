import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { cachedPreferencePairs, reusedOnboardingDrafts } from "../scripts/onboarding-embed.mts";
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL_VERSION } from "./embeddings.ts";
import { PREFERENCE_EMBEDDING_MAX_INPUTS } from "./evaluation-preferences.ts";
import {
  assessOnboardingReview,
  candidateOnboardingTopics,
  embedOnboardingTopics,
  NEW_ONBOARDING_TOPICS,
  parseOnboardingCatalog,
} from "./onboarding-topics.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function vector(value: number): number[] {
  return Array.from({ length: EMBEDDING_DIMENSIONS }, () => value);
}

function topic(id: string, label = id) {
  return {
    id,
    label,
    description_fi: `${label} suomeksi.`,
    description_en: `${label} in English.`,
  };
}

describe("onboarding catalog", () => {
  it("keeps unique approved topics and reuses unchanged cached descriptions", async () => {
    const [catalogText, preferenceText, embeddingText, catalogSource] = await Promise.all([
      readFile(resolve(root, "lib/onboarding-topics.json"), "utf8"),
      readFile(resolve(root, "evaluation/preferences.json"), "utf8"),
      readFile(resolve(root, "evaluation/preference-embeddings.json"), "utf8"),
      readFile(resolve(root, "lib/onboarding-catalog.ts"), "utf8"),
    ]);
    const catalog = parseOnboardingCatalog(JSON.parse(catalogText) as unknown);
    const preferences = JSON.parse(preferenceText) as Array<{
      personaId: string;
      description_fi: string;
      description_en: string;
    }>;
    const cached = cachedPreferencePairs(preferences, JSON.parse(embeddingText) as unknown);
    expect(catalog.embedding_model).toBe(EMBEDDING_MODEL_VERSION);
    expect(catalog.topics.length).toBeGreaterThan(0);
    expect(catalog.topics.length).toBeLessThanOrEqual(8);
    for (const topic of catalog.topics) {
      const reused = preferences.find(
        (preference) =>
          preference.description_fi === topic.description_fi &&
          preference.description_en === topic.description_en,
      );
      if (!reused) continue;
      const pair = cached.find(
        (entry) =>
          entry.description_fi === reused.description_fi &&
          entry.description_en === reused.description_en,
      );
      expect(pair?.embedding_fi).toEqual(topic.embedding_fi);
      expect(pair?.embedding_en).toEqual(topic.embedding_en);
    }
    expect(catalogSource).toContain('import "server-only"');
    expect(catalogSource).toContain("./onboarding-topics.json");
  });

  it("rejects an invalid catalog", () => {
    const first = {
      ...topic("ai-software", "AI"),
      embedding_fi: vector(1),
      embedding_en: vector(2),
    };
    const valid = {
      embedding_model: EMBEDDING_MODEL_VERSION,
      topics: [first],
    };
    expect(parseOnboardingCatalog(valid).topics).toHaveLength(1);
    expect(() =>
      parseOnboardingCatalog({
        ...valid,
        topics: [first, { ...first, id: "other", label: "Other" }],
      }),
    ).not.toThrow();
    expect(() =>
      parseOnboardingCatalog({
        ...valid,
        topics: [first, { ...first, label: "Other" }],
      }),
    ).toThrow(/unique/u);
    expect(() => parseOnboardingCatalog({ ...valid, embedding_model: "other@512" })).toThrow(
      /text-embedding-3-small@512/u,
    );
    expect(() =>
      parseOnboardingCatalog({
        ...valid,
        topics: [{ ...first, embedding_fi: [1] }],
      }),
    ).toThrow(/512-dimensional/u);
  });
});

describe("onboarding embeddings", () => {
  it("reuses cached vectors and sends at most 10 new descriptions per request", async () => {
    const cachedTopic = topic("cached-topic", "Cached");
    const fresh = Array.from({ length: 6 }, (_, index) =>
      topic(`fresh-${index + 1}`, `Fresh ${index + 1}`),
    );
    const batches: string[][] = [];
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { input: string[] };
      batches.push(body.input);
      expect(body.input.length).toBeLessThanOrEqual(PREFERENCE_EMBEDDING_MAX_INPUTS);
      return new Response(
        JSON.stringify({
          data: body.input.map((text, index) => ({
            index,
            embedding: vector(text.length),
          })),
        }),
        { status: 200 },
      );
    });
    const catalog = await embedOnboardingTopics({
      topics: [cachedTopic, ...fresh],
      cached: [
        {
          description_fi: cachedTopic.description_fi,
          description_en: cachedTopic.description_en,
          embedding_fi: vector(4),
          embedding_en: vector(5),
        },
      ],
      apiKey: "test-key",
      fetchImpl,
    });
    expect(catalog.topics[0]?.embedding_fi).toEqual(vector(4));
    expect(catalog.topics[0]?.embedding_en).toEqual(vector(5));
    expect(batches.map((batch) => batch.length)).toEqual([10, 2]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(catalog.topics[1]?.embedding_fi[0]).toBe(fresh[0]?.description_fi.length);
  });

  it("rejects an invalid embedding response", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ data: [] }), { status: 200 }),
    );
    await expect(
      embedOnboardingTopics({
        topics: [topic("fresh-topic", "Fresh")],
        cached: [],
        apiKey: "test-key",
        fetchImpl,
      }),
    ).rejects.toThrow(/invalid vector|failed/u);
  });

  it("builds the candidate list from the reused preferences and the four new topics", () => {
    const reused = [topic("ai-software", "AI and software")];
    expect(candidateOnboardingTopics(reused).map((entry) => entry.id)).toEqual([
      "ai-software",
      ...NEW_ONBOARDING_TOPICS.map((entry) => entry.id),
    ]);
    const draft = topic("ai-software", "AI and software");
    expect(
      reusedOnboardingDrafts([
        {
          personaId: draft.id,
          label: draft.label,
          description_fi: draft.description_fi,
          description_en: draft.description_en,
        },
      ]),
    ).toEqual([draft]);
  });
});

describe("onboarding review rule", () => {
  it("approves 7 of 10, leaves a short corpus unevaluable, and waits for unmarked rows", () => {
    const marks = Array.from({ length: 10 }, (_, index) => index < 7);
    expect(assessOnboardingReview(10, marks)).toEqual({ status: "approved", on_topic: 7 });
    expect(assessOnboardingReview(10, [...marks.slice(0, 6), false, false, false, false])).toEqual({
      status: "below_threshold",
      on_topic: 6,
    });
    expect(assessOnboardingReview(9, marks)).toEqual({ status: "not_evaluable", on_topic: null });
    expect(assessOnboardingReview(10, [...marks.slice(0, 9), null])).toEqual({
      status: "pending",
      on_topic: null,
    });
  });
});
