import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  NARRATION_INSTRUCTIONS,
  NARRATION_MODEL,
  NARRATION_VOICE,
  narrationHash,
  parseNarrationScript,
} from "../lib/demo-narration.ts";

// Generates one OpenAI TTS clip per scene of script.md into demo/narration/, regenerating a clip only
// when its text (or the voice settings) changed, and records measured durations in narration.json.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(root, "demo/narration");
const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey) throw new Error("Missing OPENAI_API_KEY; run through pnpm demo:narrate");

const scenes = parseNarrationScript(
  await readFile(resolve(root, "docs/course/final-video/script.md"), "utf8"),
);
await mkdir(outDir, { recursive: true });

async function synthesize(text: string): Promise<Buffer> {
  const response = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: NARRATION_MODEL,
      voice: NARRATION_VOICE,
      instructions: NARRATION_INSTRUCTIONS,
      input: text,
      response_format: "mp3",
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`TTS failed with HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

function durationSeconds(file: string): number {
  const output = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
    { encoding: "utf8" },
  );
  return Number(Number.parseFloat(output).toFixed(2));
}

type Clip = { name: string; text: string; file: string; hash: string; seconds: number };
const manifest: { id: string; title: string; cues: Clip[] }[] = [];
for (const scene of scenes) {
  const cues: Clip[] = [];
  for (const cue of scene.cues) {
    const hash = narrationHash(cue.text);
    const file = `${scene.id}-${cue.name}-${hash}.mp3`;
    const path = resolve(outDir, file);
    if (existsSync(path)) {
      console.log(`cached     ${file}`);
    } else {
      await writeFile(path, await synthesize(cue.text));
      console.log(`generated  ${file}`);
    }
    cues.push({ ...cue, file, hash, seconds: durationSeconds(path) });
  }
  manifest.push({ id: scene.id, title: scene.title, cues });
}

const keep = new Set(manifest.flatMap((scene) => scene.cues.map((cue) => cue.file)));
for (const name of await readdir(outDir)) {
  if (name.endsWith(".mp3") && !keep.has(name)) await rm(resolve(outDir, name));
}
await writeFile(resolve(outDir, "narration.json"), `${JSON.stringify(manifest, null, 2)}\n`);
const total = manifest.flatMap((scene) => scene.cues).reduce((sum, cue) => sum + cue.seconds, 0);
console.log(`${keep.size} clips, ${total.toFixed(1)} s of narration`);
