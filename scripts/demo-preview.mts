import { execFileSync } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../demo/capture");
const narrationDir = resolve(dir, "../narration");
const narration: {
  id: string;
  cues: { name: string; file: string; seconds: number }[];
}[] = JSON.parse(await readFile(resolve(narrationDir, "narration.json"), "utf8"));
const clips = (await readdir(dir))
  .filter((name) => name.endsWith(".mp4") && !name.endsWith(".narrated.mp4"))
  .sort();

function ffmpeg(args: string[]) {
  execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
}

const rows: string[] = [];
for (const clip of clips) {
  const slug = clip.replace(/\.mp4$/, "");
  const seconds = Number.parseFloat(
    execFileSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", resolve(dir, clip)],
      { encoding: "utf8" },
    ),
  );
  // One frame every ~seconds/20 so a contact sheet covers the whole scene.
  ffmpeg([
    "-i",
    resolve(dir, clip),
    "-vf",
    `fps=20/${seconds.toFixed(2)},scale=480:-1,tile=5x4`,
    "-frames:v",
    "1",
    resolve(dir, `${slug}.sheet.jpg`),
  ]);
  // Each cue's speech starts at its recorded time (later if the previous cue is still talking).
  const voice = narration.find((n) => n.id.replace(/^\d+-/, "").startsWith(slug));
  const cues: { name: string; at: number }[] = JSON.parse(
    await readFile(resolve(dir, `${slug}.cues.json`), "utf8").catch(() => "[]"),
  );
  let playable = clip;
  let talkSeconds = 0;
  if (voice && cues.length > 0) {
    playable = `${slug}.narrated.mp4`;
    const inputs = ["-i", resolve(dir, clip)];
    const delays: string[] = [];
    let free = 0;
    for (const [index, cue] of cues.entries()) {
      const spoken = voice.cues.find((c) => c.name === cue.name);
      if (!spoken) continue;
      const start = Math.max(cue.at, free);
      free = start + spoken.seconds;
      inputs.push("-i", resolve(narrationDir, spoken.file));
      delays.push(`[${index + 1}:a]adelay=${Math.round(start * 1000)}:all=1[a${index}]`);
    }
    talkSeconds = free;
    const total = Math.max(seconds, free) + 0.5;
    const mix = delays.map((_, i) => `[a${i}]`).join("");
    ffmpeg([
      ...inputs,
      "-filter_complex",
      `[0:v]tpad=stop_mode=clone:stop_duration=${total}[v];${delays.join(";")};${mix}amix=inputs=${delays.length}:normalize=0[a]`,
      "-map",
      "[v]",
      "-map",
      "[a]",
      "-t",
      total.toFixed(2),
      "-c:v",
      "libx264",
      "-crf",
      "20",
      "-c:a",
      "aac",
      resolve(dir, playable),
    ]);
  }
  rows.push(
    `<h2>${slug} (video ${seconds.toFixed(1)} s, speech ends ${talkSeconds.toFixed(1)} s)</h2><video src="${playable}" controls width="720"></video><br><img src="${slug}.sheet.jpg" width="720">`,
  );
}
await writeFile(resolve(dir, "index.html"), `<!doctype html><body>${rows.join("\n")}</body>`);
console.log(`preview: ${resolve(dir, "index.html")} (${clips.length} clips)`);
