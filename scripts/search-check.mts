import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { encodeCsv, parseCsv } from "../lib/early-ranking.ts";
import { EMBEDDING_MODEL_VERSION } from "../lib/embeddings.ts";
import { embedPreferenceDescriptions } from "../lib/evaluation-preferences.ts";
import { requireDefined } from "../lib/required.ts";
import { isLocalSupabaseProjectUrl } from "../lib/supabase/local-project.ts";
import { parseSupabaseQueryResult } from "../test/supabase-query-result.ts";

const dir = resolve("evaluation/search");
const queriesPath = resolve(dir, "queries.json");
const embeddingsPath = resolve(dir, "query-embeddings.json");
const reviewPath = resolve(dir, "review.csv");
const summaryPath = resolve(dir, "summary.json");
const manifestPath = resolve("evaluation/snapshot/manifest.json");

const columns = [
  "query_id",
  "query",
  "rubric",
  "item_id",
  "title",
  "source_name",
  "language",
  "type",
  "relevant",
];

const floors = [0.1, 0.15, 0.2] as const;

type QueryDef = {
  id: string;
  language: "fi" | "en";
  query: string;
  crossLanguageDirection: "fi->en" | "en->fi" | null;
  rubric: string;
};

type EmbeddingCache = {
  model: string;
  queries: Array<{ id: string; query: string; embedding: number[] }>;
};

type SearchHit = {
  id: string;
  url: string;
  title: string;
  source_name: string;
  language: string;
  type: string;
  published_at: string;
  score: number;
  feedback_kind: string | null;
};

type StoredHit = {
  rank: number;
  id: string;
  title: string;
  source_name: string;
  language: string;
  type: string;
  score: number;
};

type QuerySummary = {
  id: string;
  language: "fi" | "en";
  query: string;
  crossLanguageDirection: "fi->en" | "en->fi" | null;
  rubric: string;
  midpoint: StoredHit[];
  draft: StoredHit[];
};

type SummaryFile = {
  as_of: string;
  snapshot_manifest_sha256: string;
  means: Array<{ language: string; item_count: number; mean_prefix: number[] }>;
  benchmark: {
    eligible_items: number;
    cold_ms: number;
    warm_median_ms: number;
    warm_p95_ms: number;
    target_met: boolean;
    per_query: Array<{ id: string; median_ms: number; p95_ms: number }>;
  };
  queries: QuerySummary[];
  scoring?: unknown;
};

const options = { auth: { autoRefreshToken: false, persistSession: false } };

function runDraftQuery(vectorLiteral: string): StoredHit[] {
  const sql = `
    with means as (
      select
        (array_agg(mean) filter (where language = 'fi'))[1] as mu_fi,
        (array_agg(mean) filter (where language = 'en'))[1] as mu_en
      from public.embedding_language_means
      where embedding_model = 'text-embedding-3-small@512'
        and language in ('fi', 'en')
    ),
    query_vecs as (
      select
        ('${vectorLiteral}'::extensions.vector OPERATOR(extensions.-) mu_fi) as q_fi,
        ('${vectorLiteral}'::extensions.vector OPERATOR(extensions.-) mu_en) as q_en
      from means
    ),
    centered as materialized (
      select ci.id, ci.title, s.name as source_name, ci.language, ci.type,
        ci.embedding OPERATOR(extensions.-) m.mean as vector
      from public.content_items ci
      join public.sources s on s.id = ci.source_id and s.is_active
      join public.embedding_language_means m
        on m.embedding_model = ci.embedding_model and m.language = ci.language
      where ci.embedding_model = 'text-embedding-3-small@512'
        and ci.embedding is not null
        and ci.enrichment_status = 'completed'
        and nullif(pg_catalog.btrim(ci.summary), '') is not null
        and ci.published_at >= now() - interval '30 days'
        and ci.published_at <= now()
    ),
    scored as (
      select c.id, c.title, c.source_name, c.language, c.type, c.vector,
        case when extensions.vector_norm(c.vector) = 0 then 0::double precision
          else greatest(
            1::double precision - (c.vector OPERATOR(extensions.<=>) q.q_fi),
            1::double precision - (c.vector OPERATOR(extensions.<=>) q.q_en)
          )
        end as score
      from centered c, query_vecs q
    )
    select id, title, source_name, language, type, score, vector::text as vector_text
    from scored
    where score >= 0.10
    order by score desc, id
  `;
  const output = execFileSync(
    "supabase",
    ["db", "query", "--local", "--output-format", "json", sql],
    {
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    },
  );
  const parsed = parseSupabaseQueryResult(output);
  const rows = parsed.rows as Array<{
    id: string;
    title: string;
    source_name: string;
    language: string;
    type: string;
    score: number;
    vector_text: string;
  }>;

  const parseVec = (text: string) =>
    text
      .slice(1, -1)
      .split(",")
      .map((n) => Number(n));
  const cosine = (a: number[], b: number[]) => {
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < a.length; i++) {
      const av = a[i] ?? 0;
      const bv = b[i] ?? 0;
      dot += av * bv;
      na += av * av;
      nb += bv * bv;
    }
    return na === 0 || nb === 0 ? 0 : dot / (Math.sqrt(na) * Math.sqrt(nb));
  };

  const accepted: StoredHit[] = [];
  const acceptedVecs: number[][] = [];
  for (const row of rows) {
    const vec = parseVec(row.vector_text);
    const duplicate = acceptedVecs.some((acc) => cosine(vec, acc) >= 0.74);
    if (duplicate) continue;
    acceptedVecs.push(vec);
    accepted.push({
      rank: accepted.length + 1,
      id: row.id,
      title: row.title,
      source_name: row.source_name,
      language: row.language,
      type: row.type,
      score: row.score,
    });
    if (accepted.length >= 20) break;
  }
  return accepted;
}

async function loadOrComputeEmbeddings(queries: QueryDef[]): Promise<Map<string, number[]>> {
  try {
    const cached = JSON.parse(await readFile(embeddingsPath, "utf8")) as EmbeddingCache;
    if (
      cached.model === EMBEDDING_MODEL_VERSION &&
      cached.queries.length === queries.length &&
      cached.queries.every(
        (entry, index) =>
          entry.id === queries[index]?.id &&
          entry.query === queries[index]?.query &&
          entry.embedding.length === 512,
      )
    ) {
      return new Map(cached.queries.map((entry) => [entry.id, entry.embedding]));
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is required to compute query embeddings.");
  }
  const vectors = await embedPreferenceDescriptions({
    texts: queries.map((q) => q.query),
    apiKey,
  });
  const cache: EmbeddingCache = {
    model: EMBEDDING_MODEL_VERSION,
    queries: queries.map((q, index) => ({
      id: q.id,
      query: q.query,
      embedding: requireDefined(vectors[index], `embedding for ${q.id}`),
    })),
  };
  await writeFile(embeddingsPath, `${JSON.stringify(cache, null, 2)}\n`);
  return new Map(cache.queries.map((entry) => [entry.id, entry.embedding]));
}

async function scoreReview(): Promise<void> {
  const summary = JSON.parse(await readFile(summaryPath, "utf8")) as SummaryFile;
  const [header, ...rows] = parseCsv(await readFile(reviewPath, "utf8"));
  if (!header || header.join(",") !== columns.join(",")) {
    throw new Error("Unexpected review CSV header");
  }
  const judgments = new Map<string, boolean>();
  for (const [index, row] of rows.entries()) {
    if (!row.some((cell) => cell.trim())) continue;
    const mark = row[8]?.trim() ?? "";
    if (row.length !== columns.length || (mark !== "0" && mark !== "1")) {
      throw new Error(`Mark row ${index + 1} relevant as 1 or 0`);
    }
    judgments.set(`${row[0]}:${row[3]}`, mark === "1");
  }

  const floorReports = floors.map((floor) => {
    let retainedRows = 0;
    let relevantRows = 0;
    let queriesWith3Plus = 0;
    const crossHits: Array<{ id: string; direction: "fi->en" | "en->fi"; hitInTop5: boolean }> = [];

    for (const q of summary.queries) {
      const retained = q.midpoint.filter((hit) => hit.score >= floor);
      if (retained.length >= 3) queriesWith3Plus += 1;
      for (const hit of retained) {
        retainedRows += 1;
        const rel = judgments.get(`${q.id}:${hit.id}`);
        if (rel === undefined) throw new Error(`Missing judgment for ${q.id}:${hit.id}`);
        if (rel) relevantRows += 1;
      }
      if (q.crossLanguageDirection) {
        const expectedResultLang = q.crossLanguageDirection === "fi->en" ? "en" : "fi";
        const top5 = retained.slice(0, 5);
        const hitInTop5 = top5.some(
          (hit) =>
            hit.language === expectedResultLang && judgments.get(`${q.id}:${hit.id}`) === true,
        );
        crossHits.push({ id: q.id, direction: q.crossLanguageDirection, hitInTop5 });
      }
    }

    const precision = retainedRows > 0 ? relevantRows / retainedRows : 0;
    const fiToEnHits = crossHits.filter((c) => c.direction === "fi->en" && c.hitInTop5).length;
    const enToFiHits = crossHits.filter((c) => c.direction === "en->fi" && c.hitInTop5).length;
    const totalCrossHits = fiToEnHits + enToFiHits;
    const passesGate =
      precision >= 0.7 &&
      queriesWith3Plus >= 8 &&
      totalCrossHits >= 2 &&
      fiToEnHits >= 1 &&
      enToFiHits >= 1;

    return {
      floor,
      retained_rows: retainedRows,
      relevant_rows: relevantRows,
      precision,
      queries_with_3_plus: queriesWith3Plus,
      designated_cross_hits: crossHits,
      passes_gate: passesGate,
    };
  });

  const chosenFloor = floorReports.find((r) => r.passes_gate)?.floor ?? null;

  const blindComparison = (["midpoint", "draft"] as const).map((method) => {
    const counts = {
      fi_to_fi: { total: 0, relevant: 0 },
      fi_to_en: { total: 0, relevant: 0 },
      en_to_fi: { total: 0, relevant: 0 },
      en_to_en: { total: 0, relevant: 0 },
    };
    for (const q of summary.queries) {
      const top5 = q[method].slice(0, 5);
      for (const hit of top5) {
        const rel = judgments.get(`${q.id}:${hit.id}`);
        if (rel === undefined) throw new Error(`Missing judgment for ${q.id}:${hit.id}`);
        const key = `${q.language}_to_${hit.language}` as keyof typeof counts;
        if (key in counts) {
          counts[key].total += 1;
          if (rel) counts[key].relevant += 1;
        }
      }
    }
    const total = Object.values(counts).reduce((sum, c) => sum + c.total, 0);
    const relevant = Object.values(counts).reduce((sum, c) => sum + c.relevant, 0);
    return {
      method,
      top5_total: total,
      top5_relevant: relevant,
      top5_precision: total > 0 ? relevant / total : 0,
      by_language_pair: counts,
    };
  });

  const scoring = {
    chosen_floor: chosenFloor,
    floors: floorReports,
    blind_comparison_top5: blindComparison,
  };
  summary.scoring = scoring;
  await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify(scoring, null, 2));
}

async function main() {
  if (process.env.CI) throw new Error("Search review is disabled in CI");
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--score") || args.length > 1) {
    throw new Error("usage: pnpm search:check [--score]");
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !isLocalSupabaseProjectUrl(url) || !anonKey || !serviceKey) {
    throw new Error("A local Supabase URL and local keys are required");
  }

  if (args.includes("--score")) {
    await scoreReview();
    return;
  }

  const parsedQueries = JSON.parse(await readFile(queriesPath, "utf8")) as { queries: QueryDef[] };
  const queries = parsedQueries.queries;
  const embeddings = await loadOrComputeEmbeddings(queries);
  const manifestHash = createHash("sha256")
    .update(await readFile(manifestPath))
    .digest("hex");

  const service = createClient(url, serviceKey, options);
  const client = createClient(url, anonKey, options);
  const email = `search-check-${randomUUID()}@example.test`;
  const password = randomUUID();
  const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) {
    throw new Error(created.error?.message ?? "Could not create review user");
  }

  try {
    const signIn = await client.auth.signInWithPassword({ email, password });
    if (signIn.error) throw new Error(signIn.error.message);

    const meansRes = await service
      .from("embedding_language_means")
      .select("language,item_count,mean")
      .eq("embedding_model", EMBEDDING_MODEL_VERSION)
      .order("language");
    if (meansRes.error) throw new Error(meansRes.error.message);
    const meansSummary = meansRes.data.map((row) => ({
      language: row.language,
      item_count: row.item_count,
      mean_prefix: JSON.parse(row.mean as string).slice(0, 4) as number[],
    }));

    const now = new Date();
    const recent = new Date(now.getTime() - 30 * 86400000).toISOString();
    const languages = new Set(meansRes.data.map((row) => row.language));
    let eligibleCount = 0;
    for (let offset = 0; ; offset += 1000) {
      const page = await service
        .from("content_items")
        .select("id,language,summary,sources!inner(is_active)")
        .eq("sources.is_active", true)
        .eq("embedding_model", EMBEDDING_MODEL_VERSION)
        .not("embedding", "is", null)
        .eq("enrichment_status", "completed")
        .gte("published_at", recent)
        .lte("published_at", now.toISOString())
        .order("id")
        .range(offset, offset + 999);
      if (page.error) throw new Error(page.error.message);
      for (const row of page.data) {
        if (languages.has(row.language) && typeof row.summary === "string" && row.summary.trim()) {
          eligibleCount += 1;
        }
      }
      if (page.data.length < 1000) break;
    }

    const timings: number[] = [];
    const perQueryTimings: Array<{ id: string; median_ms: number; p95_ms: number }> = [];
    const querySummaries: QuerySummary[] = [];
    const pooledRows: string[][] = [];
    let coldMs = 0;

    for (const [qIndex, q] of queries.entries()) {
      const vector = requireDefined(embeddings.get(q.id), `embedding for ${q.id}`);
      const vectorLiteral = `[${vector.join(",")}]`;
      let hits: SearchHit[] = [];
      const qTimings: number[] = [];

      for (let run = 0; run < 11; run++) {
        const start = performance.now();
        const { data, error } = await client.rpc("search_items", {
          p_query: vectorLiteral,
          p_limit: 20,
        });
        const duration = performance.now() - start;
        if (error) throw new Error(error.message);
        if (qIndex === 0 && run === 0) coldMs = duration;
        if (run > 0) {
          timings.push(duration);
          qTimings.push(duration);
        }
        hits = data as SearchHit[];
      }

      qTimings.sort((a, b) => a - b);
      perQueryTimings.push({
        id: q.id,
        median_ms: (requireDefined(qTimings[4], "t4") + requireDefined(qTimings[5], "t5")) / 2,
        p95_ms: requireDefined(qTimings[9], "t9"),
      });

      const midpointStored: StoredHit[] = hits.map((hit, idx) => ({
        rank: idx + 1,
        id: hit.id,
        title: hit.title,
        source_name: hit.source_name,
        language: hit.language,
        type: hit.type,
        score: hit.score,
      }));
      const draftStored = runDraftQuery(vectorLiteral);

      querySummaries.push({
        id: q.id,
        language: q.language,
        query: q.query,
        crossLanguageDirection: q.crossLanguageDirection,
        rubric: q.rubric,
        midpoint: midpointStored,
        draft: draftStored,
      });

      const pooled = new Map<string, StoredHit>();
      for (const hit of midpointStored) pooled.set(hit.id, hit);
      for (const hit of draftStored.slice(0, 5)) {
        if (!pooled.has(hit.id)) pooled.set(hit.id, hit);
      }
      const sortedPool = [...pooled.values()].sort((a, b) => a.id.localeCompare(b.id));
      for (const item of sortedPool) {
        pooledRows.push([
          q.id,
          q.query,
          q.rubric,
          item.id,
          item.title,
          item.source_name,
          item.language,
          item.type,
          "",
        ]);
      }
    }

    timings.sort((a, b) => a - b);
    const warmMedianMs =
      (requireDefined(timings[49], "t49") + requireDefined(timings[50], "t50")) / 2;
    const warmP95Ms = requireDefined(timings[94], "t94");

    try {
      const [oldHeader, ...oldRows] = parseCsv(await readFile(reviewPath, "utf8"));
      if (!oldHeader || oldHeader.join(",") !== columns.join(",")) {
        throw new Error("Unexpected existing review CSV header");
      }
      const marks = new Map(oldRows.map((row) => [`${row[0]}:${row[3]}`, row[8]]));
      for (const row of pooledRows) {
        const mark = marks.get(`${row[0]}:${row[3]}`);
        if (mark === "0" || mark === "1") row[8] = mark;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }

    const summary: SummaryFile = {
      as_of: now.toISOString(),
      snapshot_manifest_sha256: manifestHash,
      means: meansSummary,
      benchmark: {
        eligible_items: eligibleCount,
        cold_ms: coldMs,
        warm_median_ms: warmMedianMs,
        warm_p95_ms: warmP95Ms,
        target_met: warmP95Ms < 300,
        per_query: perQueryTimings,
      },
      queries: querySummaries,
    };

    await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
    await writeFile(reviewPath, encodeCsv([columns, ...pooledRows]));
    console.log(
      JSON.stringify(
        {
          benchmark: summary.benchmark,
          pooled_review_rows: pooledRows.length,
        },
        null,
        2,
      ),
    );
    console.log(
      "Mark evaluation/search/review.csv relevant as 1 or 0, then run pnpm search:check --score.",
    );
  } finally {
    const deleted = await service.auth.admin.deleteUser(created.data.user.id);
    if (deleted.error) {
      console.error(`Could not delete review user: ${deleted.error.message}`);
      process.exitCode = 1;
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
