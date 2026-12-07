export type Segment = { start: number; end: number; speed: number };
export type Interval = { start: number; end: number };

const KEEP_SECONDS = 3;
const MAX_SPEED = 8;

// Splits a clip into segments: speech stays at normal speed; silent gaps longer than KEEP_SECONDS
// (page loads, long scrolls) are sped up, shrinking to at most KEEP_SECONDS or 1/MAX_SPEED.
export function planSegments(speech: Interval[], clipSeconds: number): Segment[] {
  const merged: Interval[] = [];
  for (const interval of [...speech].sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
    else merged.push({ start: interval.start, end: interval.end });
  }
  const segments: Segment[] = [];
  const addGap = (start: number, end: number) => {
    const length = end - start;
    if (length <= 0.05) return;
    const speed = length <= KEEP_SECONDS ? 1 : Math.min(MAX_SPEED, length / KEEP_SECONDS);
    segments.push({ start, end, speed });
  };
  let cursor = 0;
  for (const interval of merged) {
    const start = Math.min(interval.start, clipSeconds);
    const end = Math.min(interval.end, clipSeconds);
    addGap(cursor, start);
    if (end > start) segments.push({ start, end, speed: 1 });
    cursor = Math.max(cursor, end);
  }
  addGap(cursor, clipSeconds);
  return segments;
}

// Maps a time in the source clip to the time in the sped-up clip.
export function remapTime(segments: Segment[], time: number): number {
  let output = 0;
  for (const segment of segments) {
    if (time >= segment.end) output += (segment.end - segment.start) / segment.speed;
    else if (time > segment.start) return output + (time - segment.start) / segment.speed;
    else break;
  }
  return output;
}

// Breaks narration into caption lines of at most maxChars: one sentence per line when it fits,
// otherwise split into evenly sized lines.
export function captionLines(text: string, maxChars = 84): string[] {
  const lines: string[] = [];
  for (const sentence of text.match(/[^.!?]+[.!?]*\s*/gu) ?? [text]) {
    const words = sentence.trim().split(/\s+/u);
    const parts = Math.ceil(sentence.trim().length / maxChars);
    const target = sentence.trim().length / parts;
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      const closer = Math.abs(line.length - target) < Math.abs(next.length - target);
      if (line && (next.length > maxChars || (parts > 1 && closer))) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

export function srtTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 1000));
  const pad = (value: number, width: number) => String(value).padStart(width, "0");
  return `${pad(Math.floor(total / 3_600_000), 2)}:${pad(Math.floor(total / 60_000) % 60, 2)}:${pad(Math.floor(total / 1000) % 60, 2)},${pad(total % 1000, 3)}`;
}

export function chapterTime(seconds: number): string {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
