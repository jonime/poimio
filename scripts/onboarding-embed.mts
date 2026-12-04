import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EMBEDDING_MODEL_VERSION } from "../lib/embeddings.ts";
import {
  type CachedPreferencePair,
  candidateOnboardingTopics,
  embedOnboardingTopics,
  type OnboardingTopicDraft,
} from "../lib/onboarding-topics.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireVector(value: unknown, label: string): number[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "number")) {
    throw new Error(`${label} must be a numeric vector`);
  }
  return value;
}

export function cachedPreferencePairs(
  preferences: unknown,
  embeddings: unknown,
): CachedPreferencePair[] {
  if (!Array.isArray(preferences)) throw new Error("preferences must be an array");
  if (!isRecord(embeddings) || embeddings.model !== EMBEDDING_MODEL_VERSION) {
    throw new Error(`preference embeddings must use ${EMBEDDING_MODEL_VERSION}`);
  }
  if (!Array.isArray(embeddings.preferences)) {
    throw new Error("preference embeddings must contain a preferences array");
  }
  const vectors = new Map<string, { embedding_fi: number[]; embedding_en: number[] }>();
  for (const entry of embeddings.preferences) {
    if (!isRecord(entry) || typeof entry.personaId !== "string") {
      throw new Error("preference embedding is missing personaId");
    }
    vectors.set(entry.personaId, {
      embedding_fi: requireVector(entry.embedding_fi, `${entry.personaId} embedding_fi`),
      embedding_en: requireVector(entry.embedding_en, `${entry.personaId} embedding_en`),
    });
  }
  return preferences.map((entry, index) => {
    if (
      !isRecord(entry) ||
      typeof entry.personaId !== "string" ||
      typeof entry.description_fi !== "string" ||
      typeof entry.description_en !== "string"
    ) {
      throw new Error(`preference ${index + 1} is missing description fields`);
    }
    const vector = vectors.get(entry.personaId);
    if (!vector) throw new Error(`preference embeddings are missing ${entry.personaId}`);
    return {
      description_fi: entry.description_fi,
      description_en: entry.description_en,
      embedding_fi: vector.embedding_fi,
      embedding_en: vector.embedding_en,
    };
  });
}

export function reusedOnboardingDrafts(preferences: unknown): OnboardingTopicDraft[] {
  if (!Array.isArray(preferences)) throw new Error("preferences must be an array");
  return preferences.map((entry, index) => {
    if (
      !isRecord(entry) ||
      typeof entry.personaId !== "string" ||
      typeof entry.label !== "string" ||
      typeof entry.description_fi !== "string" ||
      typeof entry.description_en !== "string"
    ) {
      throw new Error(`preference ${index + 1} is missing catalog fields`);
    }
    return {
      id: entry.personaId,
      label: entry.label,
      description_fi: entry.description_fi,
      description_en: entry.description_en,
    };
  });
}

async function main(): Promise<void> {
  if (process.env.CI === "true") {
    throw new Error("Onboarding embedding is disabled in CI");
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is required; run through pnpm onboarding:embed");
  const [preferenceText, embeddingText] = await Promise.all([
    readFile(resolve(root, "evaluation/preferences.json"), "utf8"),
    readFile(resolve(root, "evaluation/preference-embeddings.json"), "utf8"),
  ]);
  const preferences = JSON.parse(preferenceText) as unknown;
  const catalog = await embedOnboardingTopics({
    topics: candidateOnboardingTopics(reusedOnboardingDrafts(preferences)),
    cached: cachedPreferencePairs(preferences, JSON.parse(embeddingText) as unknown),
    apiKey,
  });
  await writeFile(
    resolve(root, "lib/onboarding-topics.json"),
    `${JSON.stringify(catalog, null, 2)}\n`,
  );
  console.log(`Wrote ${catalog.topics.length} onboarding topics`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
