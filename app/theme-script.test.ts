import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveTheme, themeScript } from "./theme-script";

const windows: JSDOM[] = [];

function setup({
  stored,
  dark = false,
  unavailable = false,
}: {
  stored?: string | undefined;
  dark?: boolean;
  unavailable?: boolean;
} = {}) {
  const dom = new JSDOM(
    '<!doctype html><html><head><meta name="theme-color" content="#ffffff"></head></html>',
    { url: "https://example.test" },
  );
  windows.push(dom);
  const media = {
    matches: dark,
    addEventListener: vi.fn<(event: string, callback: () => void) => void>(),
    removeEventListener: vi.fn<(event: string, callback: () => void) => void>(),
  };
  const view = dom.window as unknown as Window;
  Object.defineProperty(view, "matchMedia", { value: vi.fn(() => media) });
  if (stored !== undefined) view.localStorage.setItem("poimio-theme", stored);
  if (unavailable) {
    Object.defineProperty(view, "localStorage", {
      get() {
        throw new Error("Storage unavailable");
      },
    });
  }
  runInNewContext(themeScript, {
    window: view,
    document: view.document,
    get localStorage() {
      return view.localStorage;
    },
  });
  const document = dom.window.document;
  return {
    window: view,
    media,
    isDark: () => document.documentElement.classList.contains("dark"),
    color: () => document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
  };
}

afterEach(() => {
  for (const dom of windows.splice(0)) dom.window.close();
});

describe("theme initialization", () => {
  it.each([
    { choice: "light", systemDark: true, expected: false },
    { choice: "dark", systemDark: false, expected: true },
    { choice: "system", systemDark: true, expected: true },
    { choice: "system", systemDark: false, expected: false },
  ] as const)(
    "resolves $choice with system dark=$systemDark",
    ({ choice, systemDark, expected }) => {
      expect(resolveTheme(choice, systemDark)).toBe(expected);
    },
  );

  it.each([
    { stored: "light", dark: true, expected: false, listens: false },
    { stored: "dark", dark: false, expected: true, listens: false },
    { stored: "system", dark: true, expected: true, listens: true },
    { stored: "system", dark: false, expected: false, listens: true },
    { stored: "invalid", dark: true, expected: true, listens: true },
    { stored: undefined, dark: false, expected: false, listens: true },
  ])("resolves $stored with system dark=$dark", ({ stored, dark, expected, listens }) => {
    const theme = setup({ stored, dark });
    expect(theme.isDark()).toBe(expected);
    expect(theme.color()).toBe(expected ? "#0a0a0a" : "#ffffff");
    expect(theme.media.addEventListener).toHaveBeenCalledTimes(listens ? 1 : 0);
  });

  it("falls back to system when storage is unavailable and still accepts a choice", () => {
    const theme = setup({ unavailable: true, dark: true });
    expect(theme.isDark()).toBe(true);
    expect(theme.media.addEventListener).toHaveBeenCalledTimes(1);
    theme.window.__poimioSetTheme("light");
    expect(theme.isDark()).toBe(false);
    expect(theme.color()).toBe("#ffffff");
  });

  it("updates storage, the theme, and the system listener as choices change", () => {
    const theme = setup({ stored: "light", dark: true });
    theme.window.__poimioSetTheme("dark");
    expect(theme.window.localStorage.getItem("poimio-theme")).toBe("dark");
    expect(theme.isDark()).toBe(true);
    expect(theme.color()).toBe("#0a0a0a");
    expect(theme.media.addEventListener).not.toHaveBeenCalled();

    theme.window.__poimioSetTheme("system");
    expect(theme.media.addEventListener).toHaveBeenCalledTimes(1);
    theme.media.matches = false;
    const listener = theme.media.addEventListener.mock.calls[0]?.[1];
    expect(listener).toBeDefined();
    listener?.();
    expect(theme.isDark()).toBe(false);
    expect(theme.color()).toBe("#ffffff");

    theme.window.__poimioSetTheme("dark");
    expect(theme.media.removeEventListener).toHaveBeenCalledWith("change", listener);
    expect(theme.isDark()).toBe(true);
  });
});
