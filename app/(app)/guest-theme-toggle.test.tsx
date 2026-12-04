import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { themeScript } from "@/app/theme-script";
import { GuestThemeToggle } from "./guest-theme-toggle";

let dom: JSDOM;
let container: HTMLElement;
let root: Root;

beforeEach(() => {
  dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3001" });
  const view = dom.window as unknown as Window & typeof globalThis;
  for (const [name, value] of Object.entries({
    window: view,
    document: view.document,
    navigator: view.navigator,
    HTMLElement: view.HTMLElement,
    Element: view.Element,
    Node: view.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    vi.stubGlobal(name, value);
  }
  Object.defineProperty(view, "matchMedia", {
    value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  });
  container = view.document.createElement("div");
  view.document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  dom.window.close();
  vi.unstubAllGlobals();
});

async function render(stored?: string) {
  const view = dom.window as unknown as Window;
  if (stored) view.localStorage.setItem("poimio-theme", stored);
  runInNewContext(themeScript, {
    window: view,
    document: view.document,
    localStorage: view.localStorage,
  });
  await act(async () => root.render(createElement(GuestThemeToggle)));
}

it("offers labeled choices and selects System by default", async () => {
  await render();
  expect(container.querySelector('[aria-label="Theme"]')).not.toBeNull();
  const buttons = [...container.querySelectorAll("button")];
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    "Light theme",
    "Dark theme",
    "System theme",
  ]);
  expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual([
    "false",
    "false",
    "true",
  ]);
});

it.each(["light", "dark", "system"])("selects the saved %s preference", async (choice) => {
  await render(choice);
  const selected = container.querySelector('[aria-pressed="true"]');
  expect(selected?.getAttribute("aria-label")?.toLowerCase()).toBe(`${choice} theme`);
});

it("persists and applies a selection without allowing it to be deselected", async () => {
  await render();
  const dark = container.querySelector<HTMLButtonElement>('[aria-label="Dark theme"]');
  assert(dark);
  await act(async () => dark.click());
  expect(dark.getAttribute("aria-pressed")).toBe("true");
  expect((dom.window as unknown as Window).localStorage.getItem("poimio-theme")).toBe("dark");
  expect(dom.window.document.documentElement.classList.contains("dark")).toBe(true);
  await act(async () => dark.click());
  expect(dark.getAttribute("aria-pressed")).toBe("true");
  expect((dom.window as unknown as Window).localStorage.getItem("poimio-theme")).toBe("dark");
});
