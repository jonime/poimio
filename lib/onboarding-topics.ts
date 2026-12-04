import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL_VERSION } from "./embeddings.ts";
import {
  embedPreferenceDescriptions,
  PREFERENCE_EMBEDDING_MAX_INPUTS,
} from "./evaluation-preferences.ts";
import { requireDefined } from "./required.ts";

export const MAX_ONBOARDING_TOPICS = 8;
export const ONBOARDING_REVIEW_LIMIT = 10;
export const ONBOARDING_APPROVAL_MINIMUM = 7;
const oneSentence = /^[^.!?]+[.]$/u;
const topicIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export interface OnboardingTopicDraft {
  id: string;
  label: string;
  description_fi: string;
  description_en: string;
}

export interface OnboardingTopic extends OnboardingTopicDraft {
  embedding_fi: number[];
  embedding_en: number[];
}

export interface OnboardingCatalog {
  embedding_model: string;
  topics: OnboardingTopic[];
}

export interface CachedPreferencePair {
  description_fi: string;
  description_en: string;
  embedding_fi: number[];
  embedding_en: number[];
}

export type OnboardingReviewStatus = "pending" | "approved" | "below_threshold" | "not_evaluable";

export interface OnboardingReviewAssessment {
  status: OnboardingReviewStatus;
  on_topic: number | null;
}

export const NEW_ONBOARDING_TOPICS: readonly OnboardingTopicDraft[] = [
  {
    id: "cybersecurity",
    label: "Cybersecurity",
    description_fi: "Kyberturvallisuus, tietomurrot, haittaohjelmat ja digitaalinen suojautuminen.",
    description_en: "Cybersecurity, data breaches, malware, and digital protection.",
  },
  {
    id: "finnish-news",
    label: "Finnish news and society",
    description_fi: "Suomen uutiset, yhteiskunta, politiikka ja arkea koskevat tapahtumat.",
    description_en: "Finnish news, society, politics, and everyday life in Finland.",
  },
  {
    id: "world-news",
    label: "World news",
    description_fi:
      "Kansainvälinen politiikka ja ulkomaanuutiset, mukaan lukien hallitukset, konfliktit, diplomatia ja vaalit muissa maissa.",
    description_en:
      "International politics and foreign news, including governments, conflicts, diplomacy, and elections in other countries.",
  },
  {
    id: "culture-arts",
    label: "Culture and arts",
    description_fi: "Kulttuuri, taide, kirjallisuus, musiikki ja elokuva.",
    description_en: "Culture, the arts, literature, music, and film.",
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireText(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > maxLength) {
    throw new Error(`${label} must be a non-empty string of at most ${maxLength} characters`);
  }
  return value;
}

function requireSentence(value: unknown, label: string): string {
  const text = requireText(value, label, 200);
  if (!oneSentence.test(text)) {
    throw new Error(`${label} must be one sentence ending in a period`);
  }
  return text;
}

function requireVector(value: unknown, label: string): number[] {
  if (
    !Array.isArray(value) ||
    value.length !== EMBEDDING_DIMENSIONS ||
    value.some((entry) => typeof entry !== "number" || !Number.isFinite(entry))
  ) {
    throw new Error(`${label} must be a finite ${EMBEDDING_DIMENSIONS}-dimensional vector`);
  }
  return value;
}

export function candidateOnboardingTopics(
  reused: readonly OnboardingTopicDraft[],
): OnboardingTopicDraft[] {
  return [...reused, ...NEW_ONBOARDING_TOPICS];
}

export function parseOnboardingCatalog(value: unknown): OnboardingCatalog {
  if (!isRecord(value) || !Array.isArray(value.topics)) {
    throw new Error("onboarding catalog must be an object with a topics array");
  }
  if (value.embedding_model !== EMBEDDING_MODEL_VERSION) {
    throw new Error(`onboarding catalog must use ${EMBEDDING_MODEL_VERSION}`);
  }
  if (value.topics.length < 1 || value.topics.length > MAX_ONBOARDING_TOPICS) {
    throw new Error(`onboarding catalog must contain 1 to ${MAX_ONBOARDING_TOPICS} topics`);
  }
  const topics = value.topics.map((entry, index) => {
    if (!isRecord(entry)) throw new Error(`topic ${index + 1} must be an object`);
    const id = requireText(entry.id, `topic ${index + 1} id`, 80);
    if (!topicIdPattern.test(id)) {
      throw new Error(`topic ${index + 1} id must be a lowercase slug`);
    }
    return {
      id,
      label: requireText(entry.label, `topic ${index + 1} label`, 40),
      description_fi: requireSentence(entry.description_fi, `topic ${index + 1} description_fi`),
      description_en: requireSentence(entry.description_en, `topic ${index + 1} description_en`),
      embedding_fi: requireVector(entry.embedding_fi, `topic ${index + 1} embedding_fi`),
      embedding_en: requireVector(entry.embedding_en, `topic ${index + 1} embedding_en`),
    };
  });
  if (new Set(topics.map((topic) => topic.id)).size !== topics.length) {
    throw new Error("onboarding topic ids must be unique");
  }
  if (new Set(topics.map((topic) => topic.label)).size !== topics.length) {
    throw new Error("onboarding topic labels must be unique");
  }
  return { embedding_model: EMBEDDING_MODEL_VERSION, topics };
}

function cachedVector(
  cached: readonly CachedPreferencePair[],
  topic: OnboardingTopicDraft,
): Pick<OnboardingTopic, "embedding_fi" | "embedding_en"> | undefined {
  const match = cached.find(
    (pair) =>
      pair.description_fi === topic.description_fi && pair.description_en === topic.description_en,
  );
  if (!match) return undefined;
  return {
    embedding_fi: requireVector(match.embedding_fi, `${topic.id} cached embedding_fi`),
    embedding_en: requireVector(match.embedding_en, `${topic.id} cached embedding_en`),
  };
}

export async function embedOnboardingTopics(input: {
  topics: readonly OnboardingTopicDraft[];
  cached: readonly CachedPreferencePair[];
  apiKey: string;
  fetchImpl?: typeof fetch;
}): Promise<OnboardingCatalog> {
  if (input.topics.length < 1 || input.topics.length > MAX_ONBOARDING_TOPICS) {
    throw new Error(`onboarding embedding accepts 1 to ${MAX_ONBOARDING_TOPICS} topics`);
  }
  const pending: string[] = [];
  const assignments = input.topics.map((topic) => {
    const reused = cachedVector(input.cached, topic);
    if (reused) return reused;
    pending.push(topic.description_fi, topic.description_en);
    return null;
  });
  const embedded: number[][] = [];
  for (let offset = 0; offset < pending.length; offset += PREFERENCE_EMBEDDING_MAX_INPUTS) {
    const batch = pending.slice(offset, offset + PREFERENCE_EMBEDDING_MAX_INPUTS);
    const vectors = await embedPreferenceDescriptions({
      texts: batch,
      apiKey: input.apiKey,
      ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
    });
    if (vectors.length !== batch.length) {
      throw new Error("onboarding embedding response count did not match the request");
    }
    embedded.push(...vectors);
  }
  if (embedded.length !== pending.length) {
    throw new Error("onboarding embedding response count did not match the request");
  }
  let embeddedIndex = 0;
  const topics = input.topics.map((topic, index) => {
    const reused = assignments[index];
    if (reused) return { ...topic, ...reused };
    const embedding_fi = requireDefined(embedded[embeddedIndex], `${topic.id} embedding_fi`);
    const embedding_en = requireDefined(embedded[embeddedIndex + 1], `${topic.id} embedding_en`);
    embeddedIndex += 2;
    return { ...topic, embedding_fi, embedding_en };
  });
  return parseOnboardingCatalog({
    embedding_model: EMBEDDING_MODEL_VERSION,
    topics,
  });
}

export function assessOnboardingReview(
  rowCount: number,
  marks: readonly (boolean | null)[],
): OnboardingReviewAssessment {
  if (rowCount < ONBOARDING_REVIEW_LIMIT) {
    return { status: "not_evaluable", on_topic: null };
  }
  const reviewed = marks.slice(0, ONBOARDING_REVIEW_LIMIT);
  if (reviewed.length < ONBOARDING_REVIEW_LIMIT || reviewed.some((mark) => mark === null)) {
    return { status: "pending", on_topic: null };
  }
  const onTopic = reviewed.filter((mark) => mark === true).length;
  return {
    status: onTopic >= ONBOARDING_APPROVAL_MINIMUM ? "approved" : "below_threshold",
    on_topic: onTopic,
  };
}
