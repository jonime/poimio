import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { EMBEDDING_MODEL_VERSION } from "../lib/embeddings.ts";
import { requireProductionUrl } from "../lib/evaluation-snapshot.ts";
import { centeredStorySimilarity, SAME_LANGUAGE_STORY_THRESHOLD } from "../lib/story-groups.ts";

// Read-only: lists real production items worth considering for the demo video.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dayMs = 86_400_000;

interface Item {
  id: string;
  source: string;
  type: "article" | "video";
  url: string;
  title: string;
  summary: string;
  origin: string | null;
  language: "fi" | "en";
  thumbnail: string | null;
  publishedAt: string;
  embedding: number[];
}

function productionUrl(content: string): string | undefined {
  const line = content
    .split(/\r?\n/u)
    .find((entry) => /^\s*NEXT_PUBLIC_SUPABASE_URL\s*=/u.test(entry));
  return line
    ?.slice(line.indexOf("=") + 1)
    .trim()
    .replace(/^["']|["']$/gu, "");
}

function vector(value: unknown): number[] {
  return typeof value === "string" ? (JSON.parse(value) as number[]) : (value as number[]);
}

function line(item: Item, extra = ""): string {
  const thumb = item.thumbnail ? "thumb" : "no-thumb";
  const summary = item.summary.replace(/\s+/gu, " ").slice(0, 160);
  return `- \`${item.id.slice(0, 8)}\` [${item.language}/${item.type}/${item.source}/${item.publishedAt.slice(0, 10)}/${thumb}${extra}] **${item.title}**\n  ${item.url}\n  > ${summary}`;
}

async function main(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Run through pnpm demo:candidates");
  if (url !== productionUrl(await readFile(resolve(root, ".env.production.local"), "utf8"))) {
    throw new Error("active Supabase URL must match .env.production.local");
  }
  requireProductionUrl(url);
  const client = createClient(url, key);

  const { data: sourceRows, error: sourceError } = await client
    .from("sources")
    .select("id,name")
    .eq("is_active", true);
  if (sourceError) throw new Error(sourceError.message);
  const sourceNames = new Map((sourceRows ?? []).map((row) => [String(row.id), String(row.name)]));

  const now = Date.now();
  const items: Item[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client
      .from("content_items")
      .select(
        "id,source_id,type,url,title,summary,summary_origin,language,thumbnail_url,published_at,embedding",
      )
      .eq("embedding_model", EMBEDDING_MODEL_VERSION)
      .eq("enrichment_status", "completed")
      .not("embedding", "is", null)
      .not("summary", "is", null)
      .gte("published_at", new Date(now - 30 * dayMs).toISOString())
      .lte("published_at", new Date(now).toISOString())
      .order("published_at", { ascending: false })
      .order("id")
      .range(offset, offset + 499);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      const source = sourceNames.get(String(row.source_id));
      const age = (now - Date.parse(String(row.published_at))) / dayMs;
      if (
        !source ||
        String(row.summary).trim() === "" ||
        !/^https?:\/\//u.test(String(row.url)) ||
        (row.type === "article" && age > 7) ||
        (row.language !== "fi" && row.language !== "en")
      ) {
        continue;
      }
      items.push({
        id: String(row.id),
        source,
        type: row.type as Item["type"],
        url: String(row.url),
        title: String(row.title),
        summary: String(row.summary),
        origin: row.summary_origin as string | null,
        language: row.language as Item["language"],
        thumbnail: row.thumbnail_url as string | null,
        publishedAt: String(row.published_at),
        embedding: vector(row.embedding),
      });
    }
    if ((data ?? []).length < 500) break;
  }

  const { data: meanRows, error: meanError } = await client
    .from("embedding_language_means")
    .select("language,mean")
    .eq("embedding_model", EMBEDDING_MODEL_VERSION);
  if (meanError) throw new Error(meanError.message);
  const means = new Map((meanRows ?? []).map((row) => [String(row.language), vector(row.mean)]));
  const sim = (left: Item, right: Item): number =>
    centeredStorySimilarity(
      left.embedding,
      means.get(left.language) ?? [],
      right.embedding,
      means.get(right.language) ?? [],
    );

  const visual = items.filter((item) => item.thumbnail);
  const out: string[] = ["# Demo candidates (read-only production, real items)", ""];
  const count = (predicate: (item: Item) => boolean): number => items.filter(predicate).length;
  out.push(
    `Pool: ${items.length} eligible; fi ${count((i) => i.language === "fi")}, en ${count((i) => i.language === "en")}; videos ${count((i) => i.type === "video")}; ai_generated ${count((i) => i.origin === "ai_generated")}; with thumbnail ${visual.length}.`,
    "",
  );

  out.push("## AI-generated descriptions", "");
  const ai = items.filter((item) => item.origin === "ai_generated");
  out.push(...ai.slice(0, 12).map((item) => line(item)), "");

  out.push(
    "## Cross-language pairs (EN -> FI, More like this range 0.20-0.74, both with thumbnails)",
    "",
  );
  const pairs: { score: number; en: Item; fi: Item }[] = [];
  for (const en of visual.filter((item) => item.language === "en")) {
    for (const fi of visual.filter((item) => item.language === "fi")) {
      const score = sim(en, fi);
      if (score >= 0.3) pairs.push({ score, en, fi });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  for (const pair of pairs.slice(0, 15)) {
    out.push(`### ${pair.score.toFixed(3)}`, line(pair.en), line(pair.fi), "");
  }

  out.push(
    `## Same-story pairs (same language, >= ${SAME_LANGUAGE_STORY_THRESHOLD}, different sources)`,
    "",
  );
  const stories: { score: number; left: Item; right: Item }[] = [];
  for (let a = 0; a < items.length; a += 1) {
    for (let b = a + 1; b < items.length; b += 1) {
      const left = items[a] as Item;
      const right = items[b] as Item;
      if (left.language !== right.language || left.source === right.source) continue;
      const score = sim(left, right);
      if (score >= SAME_LANGUAGE_STORY_THRESHOLD) stories.push({ score, left, right });
    }
  }
  stories.sort((x, y) => y.score - x.score);
  for (const pair of stories.slice(0, 12)) {
    out.push(`### ${pair.score.toFixed(3)}`, line(pair.left), line(pair.right), "");
  }

  out.push("## Tuning scenario keywords (electric cars more, motorsport less)", "");
  const more = /s[äa]hk[öo]auto|electric (car|vehicle)|\bEVs?\b|\bTesla\b|latausverkko/iu;
  const less = /formula|\bF1\b|moottoriurheilu|ralli|rally|grand prix|\bMotoGP\b|\bNASCAR\b/iu;
  out.push(
    "More:",
    ...items
      .filter((i) => more.test(i.title))
      .slice(0, 10)
      .map((i) => line(i)),
    "",
  );
  out.push(
    "Less:",
    ...items
      .filter((i) => less.test(i.title))
      .slice(0, 10)
      .map((i) => line(i)),
    "",
  );

  out.push("## Videos (with thumbnail, newest)", "");
  out.push(
    ...visual
      .filter((i) => i.type === "video")
      .slice(0, 12)
      .map((i) => line(i)),
    "",
  );

  const directory = resolve(root, "demo");
  await mkdir(directory, { recursive: true });
  await writeFile(resolve(directory, "candidates.md"), `${out.join("\n")}\n`);
  console.log(`Wrote demo/candidates.md from ${items.length} items. Production was read only.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
