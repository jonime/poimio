import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// Records the HTML graphics in docs/course/final-video/graphics/ like capture scenes: the page shows
// step N when the Nth narration cue of its scene starts, and the cue times are saved next to the clip.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const graphicsDir = resolve(root, "docs/course/final-video/graphics");
const outDir = resolve(root, "demo/capture");
const rawDir = resolve(outDir, "raw");

const slugs = ["how-ai-helps", "evaluation", "lesson-and-close"];
const wanted = process.argv.slice(2).filter((arg) => arg !== "--");
const selected = wanted.length > 0 ? slugs.filter((slug) => wanted.includes(slug)) : slugs;
if (selected.length === 0) throw new Error(`Unknown graphic; choose from ${slugs.join(", ")}`);

const narration: { id: string; cues: { name: string; seconds: number }[] }[] = JSON.parse(
  await readFile(resolve(root, "demo/narration/narration.json"), "utf8"),
);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

await mkdir(rawDir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const slug of selected) {
    const spoken = narration.find((n) => n.id.replace(/^\d+-/, "").startsWith(slug));
    if (!spoken) throw new Error(`No narration for ${slug}; run pnpm demo:narrate`);
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: { dir: rawDir, size: { width: 1280, height: 720 } },
    });
    const page = await context.newPage();
    await page.goto(`file://${resolve(graphicsDir, `${slug}.html`)}`);
    await page.evaluate(() => document.fonts.ready);
    const started = Date.now();
    await pause(800);
    const cues: { name: string; at: number }[] = [];
    for (const [index, cue] of spoken.cues.entries()) {
      cues.push({ name: cue.name, at: Number(((Date.now() - started) / 1000).toFixed(2)) });
      await page.evaluate((step) => {
        document.body.dataset.step = String(step);
      }, index + 1);
      await pause(cue.seconds * 1000 + 400);
    }
    await pause(1500);
    const video = page.video();
    await context.close();
    const raw = resolve(rawDir, `${slug}.webm`);
    await video?.saveAs(raw);
    const file = resolve(outDir, `${slug}.mp4`);
    execFileSync("ffmpeg", [
      ...["-v", "error", "-y", "-i", raw],
      ...["-vf", "scale=1920:1080:flags=lanczos", "-r", "30"],
      ...["-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", file],
    ]);
    await writeFile(resolve(outDir, `${slug}.cues.json`), JSON.stringify(cues, null, 2));
    console.log(`rendered ${slug}`);
  }
} finally {
  await browser.close();
}
