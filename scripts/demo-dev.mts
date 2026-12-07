import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

// Runs the app on port 3002 against the isolated demo Supabase stack (.env.demo.local).
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const demoEnv = parseEnv(readFileSync(resolve(root, ".env.demo.local"), "utf8"));
const child = spawn(
  process.execPath,
  [resolve(root, "node_modules/next/dist/bin/next"), "dev", "--port", "3002"],
  { cwd: root, stdio: "inherit", env: { ...process.env, ...demoEnv } },
);
child.on("exit", (code) => process.exit(code ?? 0));
