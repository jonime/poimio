import { describe, expect, it } from "vitest";
import { narrationHash, parseNarrationScript } from "./demo-narration.ts";

const script = `# Final Video Script

## 0:00–0:20 — Intro

On screen: title.

> First line.
> Second line.

## 0:20–0:55 — Getting started

> Pick topics.

Adjust this note.

## 1:00–1:10 — Silent

On screen: only visuals.
`;

describe("parseNarrationScript", () => {
  it("returns numbered scenes with joined quote lines and skips scenes without narration", () => {
    expect(parseNarrationScript(script)).toEqual([
      { id: "01-intro", title: "Intro", text: "First line. Second line." },
      { id: "02-getting-started", title: "Getting started", text: "Pick topics." },
    ]);
  });
});

describe("narrationHash", () => {
  it("depends on the text", () => {
    expect(narrationHash("a")).toBe(narrationHash("a"));
    expect(narrationHash("a")).not.toBe(narrationHash("b"));
  });
});
