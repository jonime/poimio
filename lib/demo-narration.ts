import { createHash } from "node:crypto";

export const NARRATION_MODEL = "gpt-4o-mini-tts";
export const NARRATION_VOICE = "marin";
export const NARRATION_INSTRUCTIONS =
  "Speak as a calm, clear presenter giving a software demo in English. Natural pace, friendly and not salesy. Pronounce Finnish words such as sähköautot naturally.";

export type NarrationCue = { name: string; text: string };
export type NarrationScene = { id: string; title: string; text: string; cues: NarrationCue[] };

// Scenes are the "## <time> — <title>" sections of script.md. Each "> " quote line is one cue that
// the capture script triggers at a specific action; "> [name] text" names the cue (default cue<N>).
export function parseNarrationScript(markdown: string): NarrationScene[] {
  const scenes: NarrationScene[] = [];
  let current: { title: string; lines: string[] } | null = null;
  const finish = () => {
    if (!current) return;
    const cues = current.lines.map((line, index): NarrationCue => {
      const named = /^\[([a-z0-9-]+)\]\s*(.*)$/u.exec(line);
      return named?.[1]
        ? { name: named[1], text: named[2] ?? "" }
        : { name: `cue${index + 1}`, text: line };
    });
    const text = cues.map((cue) => cue.text).join(" ");
    if (text) {
      const slug = current.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/gu, "-")
        .replace(/^-|-$/gu, "");
      scenes.push({
        id: `${String(scenes.length + 1).padStart(2, "0")}-${slug}`,
        title: current.title,
        text,
        cues,
      });
    }
  };
  for (const line of markdown.split("\n")) {
    const heading = /^## .*? — (.+)$/u.exec(line);
    if (heading?.[1]) {
      finish();
      current = { title: heading[1].trim(), lines: [] };
    } else if (current && line.startsWith("> ")) {
      current.lines.push(line.slice(2).trim());
    }
  }
  finish();
  return scenes;
}

// The clip changes only when the spoken text, voice, model, or style instructions change.
export function narrationHash(text: string): string {
  return createHash("sha256")
    .update(JSON.stringify([NARRATION_MODEL, NARRATION_VOICE, NARRATION_INSTRUCTIONS, text]))
    .digest("hex")
    .slice(0, 12);
}
