import { writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { requireDemoSupabaseUrl } from "../lib/demo-stack.ts";

// Saves the demo user's tuned feed preferences, so reset --with-likes can restore them.
// Run once after tuning in the demo app (for example "More electric cars, less motorsport").
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Run through pnpm demo:save-preferences");
requireDemoSupabaseUrl(url);

const client = createClient(url, key);
const { data, error } = await client
  .from("feed_preferences")
  .select("label,direction,description_fi,description_en,embedding_fi,embedding_en,embedding_model")
  .order("created_at");
if (error) throw new Error(error.message);
if (data.length === 0) throw new Error("No preferences to save; tune the feed first");
await writeFile(
  resolve(root, "demo/content/preferences.json"),
  `${JSON.stringify(data, null, 2)}\n`,
);
console.log(`Saved ${data.length} preferences`);
