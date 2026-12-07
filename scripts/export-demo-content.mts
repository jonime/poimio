import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { parseDemoManifest, selectFiller } from "../lib/demo-manifest.ts";
import { EMBEDDING_MODEL_VERSION } from "../lib/embeddings.ts";
import {
  requireProductionUrl,
  SNAPSHOT_ITEM_COLUMNS,
  SNAPSHOT_MEAN_COLUMNS,
  SNAPSHOT_SOURCE_COLUMNS,
  type SnapshotRow,
  stringifyJsonLines,
} from "../lib/evaluation-snapshot.ts";

// Read-only on production: exports the manifest's real items for the local demo.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = resolve(root, "docs/course/final-video/manifest.json");
const outputDirectory = resolve(root, "demo/content");
const dayMs = 86_400_000;

function productionUrl(content: string): string | undefined {
  const line = content
    .split(/\r?\n/u)
    .find((entry) => /^\s*NEXT_PUBLIC_SUPABASE_URL\s*=/u.test(entry));
  return line
    ?.slice(line.indexOf("=") + 1)
    .trim()
    .replace(/^["']|["']$/gu, "");
}

async function main(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Run through pnpm demo:export");
  if (url !== productionUrl(await readFile(resolve(root, ".env.production.local"), "utf8"))) {
    throw new Error("active Supabase URL must match .env.production.local");
  }
  requireProductionUrl(url);
  const client = createClient(url, key);
  const manifest = parseDemoManifest(await readFile(manifestPath, "utf8"));

  const { data: sourceData, error: sourceError } = await client
    .from("sources")
    .select(SNAPSHOT_SOURCE_COLUMNS.join(","))
    .eq("is_active", true);
  if (sourceError) throw new Error(sourceError.message);
  const sources = (sourceData ?? []) as unknown as SnapshotRow[];
  const sourceNames = new Map(sources.map((row) => [String(row.id), String(row.name)]));

  const now = Date.now();
  const pool: SnapshotRow[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client
      .from("content_items")
      .select(SNAPSHOT_ITEM_COLUMNS.join(","))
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
    const page = (data ?? []) as unknown as SnapshotRow[];
    for (const row of page) {
      const age = (now - Date.parse(String(row.published_at))) / dayMs;
      if (
        sourceNames.has(String(row.source_id)) &&
        String(row.summary).trim() !== "" &&
        /^https?:\/\//u.test(String(row.url)) &&
        (row.type !== "article" || age <= 7) &&
        (row.language === "fi" || row.language === "en")
      ) {
        pool.push(row);
      }
    }
    if (page.length < 500) break;
  }

  const heroIds = new Set(manifest.heroes.map((hero) => hero.id));
  if (manifest.filler.ids.length === 0) {
    manifest.filler.ids = selectFiller(
      pool.map((row) => ({
        id: String(row.id),
        source: String(sourceNames.get(String(row.source_id))),
        title: String(row.title),
        publishedAt: String(row.published_at),
      })),
      heroIds,
      manifest.filler.count,
    );
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`Selected ${manifest.filler.ids.length} filler items into the manifest.`);
  }

  const selectedIds = new Set([...heroIds, ...manifest.filler.ids]);
  const items = pool
    .filter((row) => selectedIds.has(String(row.id)))
    .sort(
      (left, right) =>
        String(left.published_at).localeCompare(String(right.published_at)) ||
        String(left.id).localeCompare(String(right.id)),
    );
  const missing = [...selectedIds].filter((id) => !items.some((row) => String(row.id) === id));
  if (missing.length > 0) {
    throw new Error(`Selected items are no longer eligible in production: ${missing.join(", ")}`);
  }

  const { data: meanData, error: meanError } = await client
    .from("embedding_language_means")
    .select(SNAPSHOT_MEAN_COLUMNS.join(","))
    .eq("embedding_model", EMBEDDING_MODEL_VERSION);
  if (meanError) throw new Error(meanError.message);
  const usedSourceIds = new Set(items.map((row) => String(row.source_id)));
  const usedSources = sources
    .filter((row) => usedSourceIds.has(String(row.id)))
    .sort((left, right) => String(left.id).localeCompare(String(right.id)));

  await mkdir(outputDirectory, { recursive: true });
  await Promise.all([
    writeFile(resolve(outputDirectory, "sources.jsonl"), stringifyJsonLines(usedSources)),
    writeFile(resolve(outputDirectory, "items.jsonl"), stringifyJsonLines(items)),
    writeFile(
      resolve(outputDirectory, "means.jsonl"),
      stringifyJsonLines((meanData ?? []) as unknown as SnapshotRow[]),
    ),
  ]);
  console.log(
    `Exported ${items.length} items, ${usedSources.length} sources, and ${(meanData ?? []).length} language means to demo/content. Production was read only.`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
