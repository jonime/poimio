import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { demoConfig } from "../lib/demo-stack.ts";

// A second local Supabase stack, isolated from the dev stack, used only for the final video.
// Usage: node scripts/demo-stack.mts start|stop
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workdir = resolve(root, "demo/stack");
const envFile = resolve(root, ".env.demo.local");

function supabase(...args: string[]): string {
  return execFileSync("supabase", [...args, "--workdir", workdir], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
}

async function start(): Promise<void> {
  await mkdir(resolve(workdir, "supabase"), { recursive: true });
  await writeFile(
    resolve(workdir, "supabase/config.toml"),
    demoConfig(await readFile(resolve(root, "supabase/config.toml"), "utf8")),
  );
  const migrations = resolve(workdir, "supabase/migrations");
  if (!existsSync(migrations)) await symlink(resolve(root, "supabase/migrations"), migrations);

  supabase("start");
  supabase("migration", "up", "--include-all");
  const status = JSON.parse(supabase("status", "--output-format", "json")) as Record<
    string,
    string
  >;
  const local = await readFile(resolve(root, ".env.local"), "utf8").catch(() => "");
  const openAiKey = local.match(/^OPENAI_API_KEY=(.*)$/mu)?.[1];
  const lines = [
    `NEXT_PUBLIC_SUPABASE_URL=${status.API_URL}`,
    `NEXT_PUBLIC_SUPABASE_ANON_KEY=${status.PUBLISHABLE_KEY}`,
    `SUPABASE_SERVICE_ROLE_KEY=${status.SECRET_KEY}`,
    ...(openAiKey ? [`OPENAI_API_KEY=${openAiKey}`] : []),
  ];
  await writeFile(envFile, `${lines.join("\n")}\n`, { mode: 0o600 });
  console.log(`Demo Supabase running at ${status.API_URL}; wrote .env.demo.local`);
}

const command = process.argv[2];
if (command === "start") {
  await start();
} else if (command === "stop") {
  supabase("stop");
} else {
  throw new Error("usage: node scripts/demo-stack.mts start|stop");
}
