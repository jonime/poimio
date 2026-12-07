import { execFileSync } from "node:child_process";
import { readdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../demo/capture");
const clips = (await readdir(dir)).filter((name) => name.endsWith(".mp4")).sort();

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
  rows.push(
    `<h2>${slug} (${seconds.toFixed(1)} s)</h2><video src="${clip}" controls width="720"></video><br><img src="${slug}.sheet.jpg" width="720">`,
  );
}
await writeFile(resolve(dir, "index.html"), `<!doctype html><body>${rows.join("\n")}</body>`);
console.log(`preview: ${resolve(dir, "index.html")} (${clips.length} clips)`);
