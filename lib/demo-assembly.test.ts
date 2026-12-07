import { describe, expect, it } from "vitest";
import { captionLines, chapterTime, planSegments, remapTime, srtTime } from "./demo-assembly.ts";

describe("planSegments", () => {
  it("speeds up long silent gaps and keeps speech and short gaps at normal speed", () => {
    const segments = planSegments(
      [
        { start: 1, end: 5 },
        { start: 8, end: 10 },
        { start: 40, end: 44 },
      ],
      46,
    );
    expect(segments).toEqual([
      { start: 0, end: 1, speed: 1 },
      { start: 1, end: 5, speed: 1 },
      { start: 5, end: 8, speed: 1 },
      { start: 8, end: 10, speed: 1 },
      { start: 10, end: 40, speed: 8 },
      { start: 40, end: 44, speed: 1 },
      { start: 44, end: 46, speed: 1 },
    ]);
  });

  it("merges overlapping speech", () => {
    expect(
      planSegments(
        [
          { start: 0, end: 4 },
          { start: 3, end: 6 },
        ],
        6,
      ),
    ).toEqual([{ start: 0, end: 6, speed: 1 }]);
  });
});

describe("remapTime", () => {
  it("accounts for sped-up segments before the time", () => {
    const segments = [
      { start: 0, end: 2, speed: 1 },
      { start: 2, end: 18, speed: 8 },
      { start: 18, end: 20, speed: 1 },
    ];
    expect(remapTime(segments, 1)).toBe(1);
    expect(remapTime(segments, 18)).toBe(4);
    expect(remapTime(segments, 19)).toBe(5);
  });
});

describe("captions and times", () => {
  it("wraps lines at sentence ends and the length limit", () => {
    expect(captionLines("One short. Two short.", 84)).toEqual(["One short.", "Two short."]);
    expect(captionLines("aaa bbb ccc ddd", 7)).toEqual(["aaa bbb", "ccc ddd"]);
    expect(captionLines("aaaa bbbb cccc dddd eeee", 15)).toEqual(["aaaa bbbb cccc", "dddd eeee"]);
  });
  it("formats SRT and chapter times", () => {
    expect(srtTime(3723.456)).toBe("01:02:03,456");
    expect(chapterTime(125.9)).toBe("2:05");
  });
});
