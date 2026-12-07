import { writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { requireDemoSupabaseUrl } from "../lib/demo-stack.ts";

// Saves the web-search candidates and the latest run from the demo stack, so reset --with-likes
// can restore them. Run once after Search the web in the demo app (reset --with-likes first).
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Run through pnpm demo:save-discovery");
requireDemoSupabaseUrl(url);

const client = createClient(url, key);
const candidates = await client
  .from("source_candidates")
  .select("*")
  .eq("origin", "web_search")
  .order("name");
if (candidates.error) throw new Error(candidates.error.message);
const run = await client
  .from("source_discovery_runs")
  .select("*")
  .eq("kind", "web_search")
  .order("started_at", { ascending: false })
  .limit(1);
if (run.error) throw new Error(run.error.message);
if (candidates.data.length === 0 || run.data.length === 0) {
  throw new Error("No web-search candidates to save; run Search the web first");
}
await writeFile(
  resolve(root, "demo/content/discovery.json"),
  `${JSON.stringify({ candidates: candidates.data, run: run.data[0] }, null, 2)}\n`,
);
console.log(`Saved ${candidates.data.length} candidates and the latest run`);
