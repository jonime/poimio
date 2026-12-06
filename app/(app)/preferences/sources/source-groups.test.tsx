// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SourceGroups } from "./source-groups";

vi.mock("./source-row", () => ({
  SourceRow: ({ source }: { source: { name: string } }) => createElement("p", null, source.name),
}));
it("keeps rows in their original order when visibility data is refreshed and includes new sources", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  const a = { id: "a", name: "Alpha", kind: "rss", language: "en", description: null };
  const b = { id: "b", name: "Beta", kind: "rss", language: "en", description: null };
  const c = { id: "c", name: "Charlie", kind: "rss", language: "en", description: null };
  const names = () => [...element.querySelectorAll("p")].map((item) => item.textContent);
  await act(async () =>
    root.render(createElement(SourceGroups, { sources: [a, b], hiddenIds: ["b"] })),
  );
  expect(names()).toEqual(["Alpha", "Beta"]);
  await act(async () =>
    root.render(createElement(SourceGroups, { sources: [b, a], hiddenIds: ["a"] })),
  );
  expect(names()).toEqual(["Alpha", "Beta"]);
  await act(async () =>
    root.render(createElement(SourceGroups, { sources: [c, b, a], hiddenIds: ["a"] })),
  );
  expect(names()).toEqual(["Alpha", "Beta", "Charlie"]);
  await act(async () => root.unmount());
  element.remove();
  vi.unstubAllGlobals();
});
