import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { parseDemoManifest } from "../lib/demo-manifest.ts";
import {
  DEMO_USER_EMAIL,
  DEMO_USER_PASSWORD,
  demoDateOffsetMs,
  requireDemoSupabaseUrl,
  shiftIso,
} from "../lib/demo-stack.ts";
import { parseJsonLines, type SnapshotRow } from "../lib/evaluation-snapshot.ts";

// Restores the demo database in the isolated demo Supabase stack. Refuses any other URL.
// --with-likes also seeds the demo user's likes for the discovery and interest map scenes.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const batchSize = 100;
const dayMs = 86_400_000;

async function insertBatches(
  client: SupabaseClient,
  table: string,
  rows: SnapshotRow[],
): Promise<void> {
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const { error } = await client.from(table).insert(rows.slice(offset, offset + batchSize));
    if (error) throw new Error(`inserting ${table} failed: ${error.message}`);
  }
}

// Restores the web-search candidates saved by pnpm demo:save-discovery, if any.
async function restoreDiscovery(client: SupabaseClient): Promise<void> {
  const file = resolve(root, "demo/content/discovery.json");
  if (!existsSync(file)) return;
  const saved = JSON.parse(await readFile(file, "utf8")) as {
    candidates: SnapshotRow[];
    run: SnapshotRow;
  };
  const now = new Date().toISOString();
  const run = await client
    .from("source_discovery_runs")
    .insert({ ...saved.run, started_at: now, lease_expires_at: now, finished_at: now });
  if (run.error) throw new Error(`restoring the discovery run failed: ${run.error.message}`);
  const candidates = await client
    .from("source_candidates")
    .insert(saved.candidates.map((row) => ({ ...row, scanned_at: now })));
  if (candidates.error) throw new Error(`restoring candidates failed: ${candidates.error.message}`);
}

// Restores the tuned preferences saved by pnpm demo:save-preferences, if any.
async function restorePreferences(client: SupabaseClient, userId: string): Promise<void> {
  const file = resolve(root, "demo/content/preferences.json");
  if (!existsSync(file)) return;
  const saved = JSON.parse(await readFile(file, "utf8")) as SnapshotRow[];
  const { error } = await client
    .from("feed_preferences")
    .insert(saved.map((row) => ({ ...row, user_id: userId })));
  if (error) throw new Error(`restoring preferences failed: ${error.message}`);
}

async function main(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Run through pnpm demo:reset");
  requireDemoSupabaseUrl(url);

  const manifest = parseDemoManifest(
    await readFile(resolve(root, "docs/course/final-video/manifest.json"), "utf8"),
  );
  const read = (name: string) => readFile(resolve(root, "demo/content", name), "utf8");
  const sources = parseJsonLines<SnapshotRow>(await read("sources.jsonl"), "sources.jsonl");
  const means = parseJsonLines<SnapshotRow>(await read("means.jsonl"), "means.jsonl");
  const items = parseJsonLines<SnapshotRow>(await read("items.jsonl"), "items.jsonl");

  const expectedIds = new Set([...manifest.heroes.map((h) => h.id), ...manifest.filler.ids]);
  if (items.length !== expectedIds.size || items.some((row) => !expectedIds.has(String(row.id)))) {
    throw new Error("demo/content does not match the manifest; run pnpm demo:export");
  }

  const nowMs = Date.now();
  const newest = Math.max(...items.map((row) => Date.parse(String(row.published_at))));
  const offsetMs = demoDateOffsetMs(newest, nowMs);
  const shifted: SnapshotRow[] = items.map((row) => ({
    ...row,
    published_at: shiftIso(row.published_at, offsetMs),
    created_at: shiftIso(row.created_at, offsetMs),
  }));
  const tooOld = shifted.filter(
    (row) => row.type === "article" && nowMs - Date.parse(String(row.published_at)) > 7 * dayMs,
  );
  if (tooOld.length > 0) throw new Error(`${tooOld.length} articles fall outside the 7-day window`);

  const client = createClient(url, key);
  const users = await client.auth.admin.listUsers();
  if (users.error) throw new Error(users.error.message);
  for (const user of users.data.users) {
    const { error } = await client.auth.admin.deleteUser(user.id);
    if (error) throw new Error(`deleting user failed: ${error.message}`);
  }
  for (const [table, column] of [
    ["source_candidates", "id"],
    ["source_discovery_runs", "id"],
    ["content_items", "id"],
    ["sources", "id"],
    ["embedding_language_means", "language"],
  ] as const) {
    const { error } = await client.from(table).delete().not(column, "is", null);
    if (error) throw new Error(`clearing ${table} failed: ${error.message}`);
  }

  await insertBatches(client, "sources", sources);
  await insertBatches(client, "embedding_language_means", means);
  await insertBatches(client, "content_items", shifted);
  const created = await client.auth.admin.createUser({
    email: DEMO_USER_EMAIL,
    password: DEMO_USER_PASSWORD,
    email_confirm: true,
  });
  if (created.error) throw new Error(`creating demo user failed: ${created.error.message}`);
  const admin = await client.from("admins").insert({ user_id: created.data.user.id });
  if (admin.error) throw new Error(`making the demo user an admin failed: ${admin.error.message}`);
  if (process.argv.includes("--with-likes")) {
    const likes = await client.from("feedback").insert(
      manifest.mapLikes.map((itemId) => ({
        user_id: created.data.user.id,
        item_id: itemId,
        kind: "like",
        via: "button",
      })),
    );
    if (likes.error) throw new Error(`seeding likes failed: ${likes.error.message}`);
    await restorePreferences(client, created.data.user.id);
    await restoreDiscovery(client);
  }

  await writeFile(
    resolve(root, "demo/state.json"),
    `${JSON.stringify({ resetAt: new Date(nowMs).toISOString(), dateOffsetMs: offsetMs }, null, 2)}\n`,
  );
  console.log(
    `Reset demo database: ${shifted.length} items, ${sources.length} sources, demo user ${DEMO_USER_EMAIL}. Dates shifted by ${(offsetMs / dayMs).toFixed(2)} days.`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
