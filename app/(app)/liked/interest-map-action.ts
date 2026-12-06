"use server";

import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL_VERSION } from "@/lib/embeddings";
import {
  buildInterestMap,
  type InterestMap,
  type InterestMapLike,
  type InterestMapPreference,
} from "@/lib/interest-map";
import { normalizedMean } from "@/lib/interest-map-core";
import { onboardingCatalog } from "@/lib/onboarding-catalog";
import { createClient } from "@/lib/supabase/server";

type Result = { status: "ok"; map: InterestMap } | { status: "not_enough_likes" | "error" };
interface Item {
  id: string;
  title: string;
  url: string;
  language: "fi" | "en";
  embedding: unknown;
  embedding_model: string;
  enrichment_status: string;
  summary: string | null;
  source: { name: string } | { name: string }[] | null;
}
interface Feedback {
  item_id: string;
  item: Item | Item[] | null;
}
interface Preference {
  id: string;
  label: string;
  embedding_fi: unknown;
  embedding_en: unknown;
  embedding_model: string;
}
interface Mean {
  language: "fi" | "en";
  mean: unknown;
}
function vector(value: unknown): number[] | null {
  const values = Array.isArray(value)
    ? value
    : typeof value === "string" && value.startsWith("[") && value.endsWith("]")
      ? value.slice(1, -1).split(",").map(Number)
      : [];
  return values.length === EMBEDDING_DIMENSIONS &&
    values.every((entry) => typeof entry === "number" && Number.isFinite(entry))
    ? values
    : null;
}
function subtract(value: number[], mean: number[]): number[] {
  return value.map((entry, i) => entry - (mean[i] ?? 0));
}
export async function loadInterestMap(): Promise<Result> {
  try {
    const client = await createClient();
    const { data: claims, error: claimsError } = await client.auth.getClaims();
    const userId = claims?.claims?.sub;
    if (claimsError || !userId) return { status: "error" };
    const { data: meanRows, error: meansError } = await client
      .from("embedding_language_means")
      .select("language,mean")
      .eq("embedding_model", EMBEDDING_MODEL_VERSION);
    if (meansError) return { status: "error" };
    const means = new Map(
      ((meanRows ?? []) as Mean[]).flatMap((row) => {
        const parsed = vector(row.mean);
        return parsed ? [[row.language, parsed] as const] : [];
      }),
    );
    const likes: InterestMapLike[] = [];
    const pageSize = 500;
    for (let offset = 0; likes.length < 200; offset += pageSize) {
      const { data, error } = await client
        .from("feedback")
        .select(
          "item_id,item:content_items(id,title,url,language,embedding,embedding_model,enrichment_status,summary,source:sources(name))",
        )
        .eq("user_id", userId)
        .eq("kind", "like")
        .order("updated_at", { ascending: false })
        .order("item_id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (error) return { status: "error" };
      const rows = (data ?? []) as unknown as Feedback[];
      for (const row of rows) {
        const item = Array.isArray(row.item) ? row.item[0] : row.item;
        if (
          !item ||
          item.embedding_model !== EMBEDDING_MODEL_VERSION ||
          item.enrichment_status !== "completed" ||
          !item.summary?.trim()
        )
          continue;
        const embedding = vector(item.embedding);
        const mean = means.get(item.language);
        if (!embedding || !mean) continue;
        const source = Array.isArray(item.source) ? item.source[0] : item.source;
        likes.push({
          id: item.id,
          title: item.title,
          url: item.url,
          source: source?.name ?? "Unknown source",
          language: item.language,
          vector: normalizedMean([subtract(embedding, mean)]),
        });
        if (likes.length === 200) break;
      }
      if (rows.length < pageSize) break;
    }
    if (likes.length < 5) return { status: "not_enough_likes" };
    const preferences: InterestMapPreference[] = [];
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await client
        .from("feed_preferences")
        .select("id,label,embedding_fi,embedding_en,embedding_model")
        .eq("user_id", userId)
        .eq("direction", "more")
        .eq("embedding_model", EMBEDDING_MODEL_VERSION)
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (error) return { status: "error" };
      const rows = (data ?? []) as Preference[];
      for (const row of rows) {
        const vectors = (["fi", "en"] as const).flatMap((language) => {
          const mean = means.get(language);
          const embedding = vector(language === "fi" ? row.embedding_fi : row.embedding_en);
          return mean && embedding ? [subtract(embedding, mean)] : [];
        });
        if (vectors.length)
          preferences.push({ id: row.id, label: row.label, vector: normalizedMean(vectors) });
      }
      if (rows.length < pageSize) break;
    }
    const topics = onboardingCatalog().topics.flatMap((topic) => {
      const fi = means.get("fi");
      const en = means.get("en");
      return fi && en
        ? [
            {
              id: topic.id,
              label: topic.label,
              vector: normalizedMean([
                subtract(topic.embedding_fi, fi),
                subtract(topic.embedding_en, en),
              ]),
            },
          ]
        : [];
    });
    return { status: "ok", map: buildInterestMap({ likes, preferences, topics, threshold: 0.2 }) };
  } catch {
    return { status: "error" };
  }
}
