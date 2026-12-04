import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { encodeCsv, parseCsv } from "../lib/early-ranking.ts";
import { requireDefined } from "../lib/required.ts";
import { isLocalSupabaseProjectUrl } from "../lib/supabase/local-project.ts";

const dir = resolve("evaluation/related");
const anchorPath = resolve(dir, "anchors.json");
const reviewPath = resolve(dir, "review.csv");
const summaryPath = resolve(dir, "summary.json");
const columns = [
  "anchor_id",
  "anchor_title",
  "anchor_language",
  "item_id",
  "title",
  "language",
  "similarity",
  "related",
];
type Anchor = {
  id: string;
  title: string;
  language: string;
  type: string;
  source_id: string;
  published_at: string;
};
type Result = { id: string; title: string; language: string; similarity: number };
const options = { auth: { autoRefreshToken: false, persistSession: false } };

async function main() {
  if (process.env.CI) throw new Error("Related review is disabled in CI");
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--score") || args.length > 1)
    throw new Error("usage: pnpm related:check [--score]");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !isLocalSupabaseProjectUrl(url) || !anonKey || !serviceKey)
    throw new Error("A local Supabase URL and local keys are required");
  if (args.includes("--score")) {
    const [header, ...rows] = parseCsv(await readFile(reviewPath, "utf8"));
    if (!header || header.join(",") !== columns.join(","))
      throw new Error("Unexpected review CSV header");
    const records = rows
      .filter((row) => row.some((cell) => cell.trim()))
      .map((row, index) => {
        if (row.length !== columns.length || !["0", "1"].includes(row[7] ?? ""))
          throw new Error(`Mark row ${index + 1} related as 1 or 0`);
        const similarity = Number(row[6]);
        if (!Number.isFinite(similarity)) throw new Error(`Invalid similarity in row ${index + 1}`);
        return {
          anchor_id: row[0],
          anchor_language: row[2],
          item_id: row[3],
          language: row[5],
          similarity,
          related: row[7] === "1",
        };
      });
    const positives = records.filter((row) => row.related).length;
    const precision = records.length ? positives / records.length : null;
    const cross = records.filter((row) => row.language !== row.anchor_language);
    const demo = cross.find((row) => row.related)?.anchor_id ?? null;
    const summary = {
      floor: 0.2,
      coverage: records.length,
      precision,
      verdict:
        records.length < 40
          ? "inconclusive"
          : precision !== null && precision >= 0.7
            ? "pass"
            : "below_target",
      cross_language_rows: cross.length,
      demo_anchor_id: demo,
      rows: records,
    };
    await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
    console.log(JSON.stringify({ ...summary, rows: undefined }, null, 2));
    return;
  }
  const service = createClient(url, serviceKey, options);
  const client = createClient(url, anonKey, options);
  const email = `related-${randomUUID()}@example.test`;
  const password = randomUUID();
  const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user)
    throw new Error(created.error?.message ?? "Could not create review user");
  try {
    const signIn = await client.auth.signInWithPassword({ email, password });
    if (signIn.error) throw new Error(signIn.error.message);
    await mkdir(dir, { recursive: true });
    let anchors: Anchor[];
    try {
      const anchorIds = JSON.parse(await readFile(anchorPath, "utf8")) as string[];
      if (
        !Array.isArray(anchorIds) ||
        anchorIds.length !== 10 ||
        anchorIds.some((id) => typeof id !== "string") ||
        new Set(anchorIds).size !== 10
      )
        throw new Error("Invalid fixed anchors");
      const saved = await service
        .from("content_items")
        .select("id,title,language,type,source_id,published_at")
        .in("id", anchorIds);
      if (saved.error) throw new Error(saved.error.message);
      const byId = new Map(saved.data.map((row) => [row.id, row]));
      anchors = anchorIds.map((id) => requireDefined(byId.get(id), `anchor ${id}`));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const candidates: Anchor[] = [];
      const eligibleMeans = await service
        .from("embedding_language_means")
        .select("language")
        .eq("embedding_model", "text-embedding-3-small@512");
      if (eligibleMeans.error) throw new Error(eligibleMeans.error.message);
      const eligibleLanguages = new Set(eligibleMeans.data.map((row) => row.language));
      for (let offset = 0; ; offset += 1000) {
        const page = await service
          .from("content_items")
          .select("id,title,language,type,source_id,published_at,summary")
          .eq("embedding_model", "text-embedding-3-small@512")
          .not("embedding", "is", null)
          .eq("enrichment_status", "completed")
          .order("published_at", { ascending: false })
          .order("id")
          .range(offset, offset + 999);
        if (page.error) throw new Error(page.error.message);
        candidates.push(
          ...page.data
            .filter(
              (row) =>
                eligibleLanguages.has(row.language) &&
                typeof row.summary === "string" &&
                row.summary.trim(),
            )
            .map(({ summary: _summary, ...row }) => row),
        );
        if (page.data.length < 1000) break;
      }
      const used = new Set<string>();
      anchors = [];
      for (const [type, language, count] of [
        ["article", "fi", 4],
        ["article", "en", 4],
        ["video", null, 2],
      ] as const) {
        const selected: Anchor[] = [];
        for (const row of candidates) {
          if (selected.length === count) break;
          if (
            row.type !== type ||
            (language && row.language !== language) ||
            used.has(row.source_id)
          )
            continue;
          selected.push(row);
          used.add(row.source_id);
        }
        if (selected.length !== count)
          throw new Error(
            `Not enough distinct sources for ${language ?? "any language"} ${type} anchors`,
          );
        anchors.push(...selected);
      }
      await writeFile(
        anchorPath,
        `${JSON.stringify(
          anchors.map((anchor) => anchor.id),
          null,
          2,
        )}\n`,
      );
    }
    const now = new Date();
    const recent = new Date(now.getTime() - 30 * 86400000).toISOString();
    const means = await service
      .from("embedding_language_means")
      .select("language")
      .eq("embedding_model", "text-embedding-3-small@512");
    if (means.error) throw new Error(means.error.message);
    const languages = new Set(means.data.map((row) => row.language));
    const candidateIds = new Set<string>();
    for (let offset = 0; ; offset += 1000) {
      const page = await service
        .from("content_items")
        .select("id,language,summary,sources!inner(is_active)")
        .eq("sources.is_active", true)
        .eq("embedding_model", "text-embedding-3-small@512")
        .not("embedding", "is", null)
        .eq("enrichment_status", "completed")
        .gte("published_at", recent)
        .lte("published_at", now.toISOString())
        .order("id")
        .range(offset, offset + 999);
      if (page.error) throw new Error(page.error.message);
      for (const row of page.data) {
        if (languages.has(row.language) && typeof row.summary === "string" && row.summary.trim())
          candidateIds.add(row.id);
      }
      if (page.data.length < 1000) break;
    }
    const review: string[][] = [];
    const timings: number[] = [];
    const perAnchor: { id: string; candidate_count: number; median_ms: number; p95_ms: number }[] =
      [];
    let cold = 0;
    for (const [index, anchor] of anchors.entries()) {
      let rows: Result[] = [];
      const anchorTimings: number[] = [];
      for (let run = 0; run < 11; run++) {
        const start = performance.now();
        const { data, error } = await client.rpc("get_similar_items", {
          p_item_id: anchor.id,
          p_limit: 5,
        });
        const duration = performance.now() - start;
        if (error) throw new Error(error.message);
        if (index === 0 && run === 0) cold = duration;
        if (run > 0) {
          timings.push(duration);
          anchorTimings.push(duration);
        }
        rows = data as Result[];
      }
      anchorTimings.sort((a, b) => a - b);
      perAnchor.push({
        id: anchor.id,
        candidate_count: candidateIds.size - (candidateIds.has(anchor.id) ? 1 : 0),
        median_ms:
          (requireDefined(anchorTimings[4], "timing") +
            requireDefined(anchorTimings[5], "timing")) /
          2,
        p95_ms: requireDefined(anchorTimings[9], "timing"),
      });
      for (const row of rows)
        review.push([
          anchor.id,
          anchor.title,
          anchor.language,
          row.id,
          row.title,
          row.language,
          String(row.similarity),
          "",
        ]);
    }
    timings.sort((a, b) => a - b);
    const median =
      (requireDefined(timings[49], "timing") + requireDefined(timings[50], "timing")) / 2;
    const p95 = requireDefined(timings[94], "timing");
    try {
      const [oldHeader, ...oldRows] = parseCsv(await readFile(reviewPath, "utf8"));
      if (!oldHeader || oldHeader.join(",") !== columns.join(","))
        throw new Error("Unexpected existing review CSV header");
      const marks = new Map(oldRows.map((row) => [`${row[0]}:${row[3]}`, row[7]]));
      for (const row of review) {
        const mark = marks.get(`${row[0]}:${row[3]}`);
        if (mark === "0" || mark === "1") row[7] = mark;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await writeFile(reviewPath, encodeCsv([columns, ...review]));
    console.log(
      JSON.stringify(
        {
          eligible_items: candidateIds.size,
          warm_median_ms: median,
          warm_p95_ms: p95,
          cold_ms: cold,
          window_days: 30,
          coverage: review.length,
          target_met: perAnchor.every((row) => row.median_ms < 300),
          anchors: perAnchor,
        },
        null,
        2,
      ),
    );
    console.log("Mark review.csv related as 1 or 0, then run pnpm related:check --score.");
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
