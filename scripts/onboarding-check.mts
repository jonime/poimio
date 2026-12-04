import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { requireLocalSupabaseUrl } from "../lib/evaluation-snapshot.ts";
import {
  encodeReviewCsv,
  mergeReviewMarks,
  ONBOARDING_BASELINE_ID,
  type OnboardingReviewRow,
  parseReviewCsv,
  reviewRows,
  summarizeOnboardingReview,
} from "../lib/onboarding-review.ts";
import { parseOnboardingCatalog } from "../lib/onboarding-topics.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDirectory = resolve(root, "evaluation/onboarding");
const reviewPath = resolve(outputDirectory, "review.csv");
const summaryPath = resolve(outputDirectory, "summary.json");

function vectorLiteral(vector: readonly number[]): string {
  return `[${vector.join(",")}]`;
}

async function existingReview(): Promise<OnboardingReviewRow[]> {
  try {
    return parseReviewCsv(await readFile(reviewPath, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function feedTitles(client: SupabaseClient): Promise<string[]> {
  const { data, error } = await client.rpc("get_feed", { p_limit: 10 });
  if (error) throw new Error(`Loading the onboarding review feed failed: ${error.message}`);
  return ((data ?? []) as Array<{ title?: unknown }>).map((row, index) => {
    if (typeof row.title !== "string" || row.title.trim().length === 0) {
      throw new Error(`Feed row ${index + 1} is missing a title`);
    }
    return row.title;
  });
}

async function writeSummary(
  embeddingModel: string,
  topicIds: readonly string[],
  rows: readonly OnboardingReviewRow[],
): Promise<void> {
  const summary = summarizeOnboardingReview({ embeddingModel, topicIds, rows });
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  const approved = summary.topics.filter((topic) => topic.status === "approved").length;
  console.log(
    `Wrote ${summary.topics.length} topic reviews (${approved} approved, baseline ${summary.baseline.row_count} rows)`,
  );
  if (approved < 3 && summary.topics.every((topic) => topic.status !== "pending")) {
    console.log(
      "Fewer than 3 topics are approved; the spec stops unless content or descriptions change.",
    );
  }
}

async function main(): Promise<void> {
  if (process.env.CI === "true") {
    throw new Error("Onboarding review is disabled in CI");
  }
  const scoreOnly = process.argv.includes("--score");
  if (process.argv.slice(2).some((argument) => argument !== "--score")) {
    throw new Error("usage: pnpm onboarding:check [--score]");
  }
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!projectUrl || !anonKey || !serviceRoleKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY are required; run through pnpm onboarding:check",
    );
  }
  requireLocalSupabaseUrl(projectUrl);

  const catalog = parseOnboardingCatalog(
    JSON.parse(await readFile(resolve(root, "lib/onboarding-topics.json"), "utf8")) as unknown,
  );
  if (scoreOnly) {
    await writeSummary(
      catalog.embedding_model,
      catalog.topics.map((topic) => topic.id),
      parseReviewCsv(await readFile(reviewPath, "utf8")),
    );
    return;
  }
  const service = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const email = `onboarding-${randomUUID()}@example.test`;
  const password = randomUUID();
  const created = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.error || !created.data.user) {
    throw new Error(`Creating the review user failed: ${created.error?.message ?? "missing user"}`);
  }
  const userId = created.data.user.id;
  let reviewError: unknown;
  let cleanupError: Error | undefined;
  try {
    const userClient = createClient(projectUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const signedIn = await userClient.auth.signInWithPassword({ email, password });
    if (signedIn.error)
      throw new Error(`Signing in the review user failed: ${signedIn.error.message}`);

    const rows = reviewRows(ONBOARDING_BASELINE_ID, await feedTitles(userClient));
    for (const topic of catalog.topics) {
      const preferenceId = randomUUID();
      const inserted = await service.from("feed_preferences").insert({
        id: preferenceId,
        user_id: userId,
        label: topic.label,
        direction: "more",
        description_fi: topic.description_fi,
        description_en: topic.description_en,
        embedding_fi: vectorLiteral(topic.embedding_fi),
        embedding_en: vectorLiteral(topic.embedding_en),
        embedding_model: catalog.embedding_model,
      });
      if (inserted.error) {
        throw new Error(`Saving review topic ${topic.id} failed: ${inserted.error.message}`);
      }
      let feedError: unknown;
      try {
        rows.push(...reviewRows(topic.id, await feedTitles(userClient)));
      } catch (error) {
        feedError = error;
      }
      const deleted = await service.from("feed_preferences").delete().eq("id", preferenceId);
      if (deleted.error) {
        throw new Error(
          `Deleting review topic ${topic.id} failed: ${deleted.error.message}${
            feedError instanceof Error ? `; feed: ${feedError.message}` : ""
          }`,
        );
      }
      if (feedError) throw feedError;
    }

    const merged = mergeReviewMarks(rows, await existingReview());
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(reviewPath, encodeReviewCsv(merged), { mode: 0o600 });
    await writeSummary(
      catalog.embedding_model,
      catalog.topics.map((topic) => topic.id),
      merged,
    );
  } catch (error) {
    reviewError = error;
  } finally {
    const deleted = await service.auth.admin.deleteUser(userId);
    if (deleted.error) {
      cleanupError = new Error(`Deleting the review user failed: ${deleted.error.message}`);
    }
  }
  if (cleanupError && reviewError instanceof Error) {
    throw new Error(`${reviewError.message}; ${cleanupError.message}`);
  }
  if (cleanupError) throw cleanupError;
  if (reviewError) throw reviewError;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
