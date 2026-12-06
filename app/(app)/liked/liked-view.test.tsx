// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import LikedView from "./liked-view";

const { load } = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./interest-map-action", () => ({ loadInterestMap: load }));
vi.mock("./liked-list", () => ({ default: () => <div>Original list</div> }));
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
async function render() {
  await act(async () => {
    root.render(<LikedView items={[]} renderedAt="2026-01-01" />);
  });
}
async function click(label: string) {
  const button = [...container.querySelectorAll("button")].find(
    (entry) => entry.textContent === label,
  );
  assert(button);
  await act(async () => {
    button.click();
  });
}
it("defaults to the list and loads only when map is selected, then shows the empty state", async () => {
  load.mockResolvedValue({ status: "not_enough_likes" });
  await render();
  expect(container.textContent).toContain("Original list");
  expect(load).not.toHaveBeenCalled();
  await click("Map");
  expect(load).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("Like at least 5 items");
  await click("List");
  await click("Map");
  expect(load).toHaveBeenCalledOnce();
});
it("shows loading and allows retry after an error", async () => {
  let resolve: (value: unknown) => void = () => {};
  load
    .mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    )
    .mockResolvedValueOnce({ status: "not_enough_likes" });
  await render();
  await click("Map");
  expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  await act(async () => resolve({ status: "error" }));
  expect(container.textContent).toContain("could not be loaded");
  await click("Try again");
  expect(container.textContent).toContain("Like at least 5 items");
});
it("draws dots, Finnish outlines, stars and provides expandable safe links", async () => {
  load.mockResolvedValue({
    status: "ok",
    map: {
      groups: [{ index: 0, label: "Topic", label_source: "topic", size: 2, color: 1 }],
      points: [
        {
          id: "1",
          kind: "like",
          title: "Finnish item",
          language: "fi",
          url: "https://example.com/1",
          source: "News",
          group: 0,
          x: 0.3,
          y: 0.5,
        },
        {
          id: "2",
          kind: "like",
          title: "Unsafe item",
          language: "en",
          url: "javascript:alert(1)",
          source: "News",
          group: 0,
          x: 0.4,
          y: 0.5,
        },
        {
          id: "p",
          kind: "preference",
          title: "My interest",
          language: null,
          url: null,
          source: null,
          group: null,
          x: 0.5,
          y: 0.6,
        },
      ],
    },
  });
  await render();
  await click("Map");
  const svg = container.querySelector("svg[role=img]");
  assert(svg);
  expect(svg.getAttribute("aria-label")).toBe("Map of 2 liked items in 1 group");
  expect(svg.querySelectorAll("circle")).toHaveLength(2);
  expect(svg.querySelector("circle")?.getAttribute("stroke")).toBe("var(--card-foreground)");
  expect(svg.textContent).toContain("My interest");
  expect(svg.textContent).toContain("Finnish item");
  expect(svg.querySelector("a")?.getAttribute("tabindex")).toBe("-1");
  expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
  const details = container.querySelector("details");
  assert(details);
  expect(details.textContent).toContain("Topic (2)");
  expect(details.querySelector('a[href="https://example.com/1"]')).not.toBeNull();
});
