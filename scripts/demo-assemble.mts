import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  captionLines,
  chapterTime,
  planSegments,
  remapTime,
  srtTime,
} from "../lib/demo-assembly.ts";

// Builds the final video from demo/assets/intro.mp4, the captured/graphic scene clips and the cue
// narration: silent stretches are sped up, each cue's speech is placed at its recorded action, and
// the SRT captions and plain-text transcript (with YouTube chapters) are written next to the video.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const captureDir = resolve(root, "demo/capture");
const narrationDir = resolve(root, "demo/narration");
const outDir = resolve(root, "demo/out");
const partsDir = resolve(outDir, "parts");

type Cue = { name: string; text: string; file: string; seconds: number };
const narration: { id: string; title: string; cues: Cue[] }[] = JSON.parse(
  await readFile(resolve(narrationDir, "narration.json"), "utf8"),
);

const run = (command: string, args: string[]) =>
  execFileSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const ffmpeg = (args: string[]) => run("ffmpeg", ["-v", "error", "-y", ...args]);
const duration = (file: string) =>
  Number.parseFloat(
    run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]),
  );
const encode = ["-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30"].concat([
  "-c:a",
  "aac",
  "-b:a",
  "192k",
  "-ar",
  "48000",
  "-ac",
  "2",
]);

await mkdir(partsDir, { recursive: true });

type Caption = { start: number; end: number; text: string };
const captions: Caption[] = [];
const chapters: { start: number; title: string }[] = [];
const transcript: string[] = [];
const parts: string[] = [];
let offset = 0;

// The supplied intro keeps its own audio.
const introPart = resolve(partsDir, "00-intro-clip.mp4");
ffmpeg([
  ...["-i", resolve(root, "demo/assets/intro.mp4")],
  ...["-vf", "scale=1920:1080,fps=30,format=yuv420p"],
  ...encode,
  introPart,
]);
parts.push(introPart);
chapters.push({ start: 0, title: "Poimio" });
offset += duration(introPart);

for (const scene of narration) {
  const slug = scene.id.replace(/^\d+-/, "");
  const clipName = [
    "intro",
    "getting-started",
    "learning-interests",
    "tune-feed",
    "discover-more",
    "other-features",
    "adding-sources",
    "how-ai-helps",
    "evaluation",
    "lesson-and-close",
  ].find((name) => slug.startsWith(name));
  if (!clipName) throw new Error(`No clip for narration scene ${scene.id}`);
  const clip = resolve(captureDir, `${clipName}.mp4`);
  const cueTimes: { name: string; at: number }[] = JSON.parse(
    await readFile(resolve(captureDir, `${clipName}.cues.json`), "utf8"),
  );
  const clipSeconds = duration(clip);
  const placed = cueTimes.map((time) => {
    const cue = scene.cues.find((c) => c.name === time.name);
    if (!cue) throw new Error(`Cue ${time.name} is missing from the narration of ${scene.id}`);
    return { cue, at: time.at };
  });
  const segments = planSegments(
    placed.map(({ cue, at }) => ({ start: at, end: at + cue.seconds })),
    clipSeconds,
  );

  const filters = segments.map(
    (s, i) => `[0:v]trim=start=${s.start}:end=${s.end},setpts=(PTS-STARTPTS)/${s.speed}[v${i}]`,
  );
  const videoSeconds = remapTime(segments, clipSeconds);
  const inputs = ["-i", clip];
  const audioLabels: string[] = [];
  let free = 0;
  const sceneCaptions: Caption[] = [];
  for (const [index, { cue, at }] of placed.entries()) {
    const start = Math.max(remapTime(segments, at), free);
    free = start + cue.seconds;
    inputs.push("-i", resolve(narrationDir, cue.file));
    filters.push(
      `[${index + 1}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(start * 1000)}:all=1[a${index}]`,
    );
    audioLabels.push(`[a${index}]`);
    const lines = captionLines(cue.text);
    const totalChars = lines.reduce((sum, line) => sum + line.length, 0);
    let cursor = start;
    for (const line of lines) {
      const length = (line.length / totalChars) * cue.seconds;
      sceneCaptions.push({ start: offset + cursor, end: offset + cursor + length, text: line });
      cursor += length;
    }
  }
  const total = Math.max(videoSeconds, free) + 0.5;
  filters.push(
    `${segments.map((_, i) => `[v${i}]`).join("")}concat=n=${segments.length}:v=1:a=0,fps=30,tpad=stop_mode=clone:stop_duration=${total},trim=duration=${total.toFixed(3)},fade=t=in:d=0.25,fade=t=out:st=${(total - 0.25).toFixed(3)}:d=0.25,format=yuv420p[v]`,
    `${audioLabels.join("")}amix=inputs=${audioLabels.length}:normalize=0,apad,atrim=duration=${total.toFixed(3)}[a]`,
  );
  const part = resolve(partsDir, `${scene.id}.mp4`);
  ffmpeg([
    ...inputs,
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[v]",
    "-map",
    "[a]",
    ...encode,
    part,
  ]);

  captions.push(...sceneCaptions);
  chapters.push({ start: offset, title: scene.title });
  transcript.push(`${scene.title}\n${scene.cues.map((c) => c.text).join(" ")}`);
  parts.push(part);
  console.log(`${scene.id}: ${clipSeconds.toFixed(1)} s clip -> ${total.toFixed(1)} s`);
  offset += duration(part);
}

const list = resolve(partsDir, "parts.txt");
await writeFile(list, parts.map((part) => `file '${part}'`).join("\n"));
const finalVideo = resolve(outDir, "poimio-demo.mp4");
const joined = resolve(partsDir, "joined.mp4");
ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);
// Loudness target for online video (YouTube plays quieter audio unchanged).
ffmpeg([
  "-i",
  joined,
  "-c:v",
  "copy",
  "-af",
  "loudnorm=I=-16:TP=-1.5:LRA=11",
  "-c:a",
  "aac",
  "-b:a",
  "192k",
  finalVideo,
]);

await writeFile(
  resolve(outDir, "poimio-demo.srt"),
  captions
    .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`)
    .join("\n"),
);
await writeFile(
  resolve(outDir, "poimio-demo.txt"),
  `Chapters\n${chapters.map((c) => `${chapterTime(c.start)} ${c.title}`).join("\n")}\n\nTranscript\n\n${transcript.join("\n\n")}\n`,
);
console.log(`final video: ${finalVideo} (${(duration(finalVideo) / 60).toFixed(1)} min)`);
