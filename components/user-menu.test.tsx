import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UserMenu } from "./user-menu";

vi.mock("@/app/auth/actions", () => ({ signOut: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) =>
    createElement("a", { ...props, href }, children),
}));
vi.mock("@/components/ui/dropdown-menu", async () => {
  const React = await import("react");
  const RadioContext = React.createContext({
    value: "system",
    onValueChange: (_value: string) => {},
  });
  return {
    DropdownMenu: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    DropdownMenuTrigger: ({
      children,
      render,
    }: {
      children: React.ReactNode;
      render: React.ReactElement<{ children?: React.ReactNode }>;
    }) => React.cloneElement(render, {}, children),
    DropdownMenuContent: ({ children }: { children: React.ReactNode }) =>
      React.createElement("div", { role: "menu" }, children),
    DropdownMenuGroup: ({ children }: { children: React.ReactNode }) =>
      React.createElement("div", { role: "group" }, children),
    DropdownMenuLabel: ({ children }: { children: React.ReactNode }) =>
      React.createElement("div", null, children),
    DropdownMenuRadioGroup: ({
      children,
      value,
      onValueChange,
    }: {
      children: React.ReactNode;
      value: string;
      onValueChange: (value: string) => void;
    }) => React.createElement(RadioContext.Provider, { value: { value, onValueChange } }, children),
    DropdownMenuRadioItem: ({
      children,
      value,
      "aria-label": label,
    }: {
      children: React.ReactNode;
      value: string;
      "aria-label": string;
    }) => {
      const group = React.useContext(RadioContext);
      return React.createElement(
        "button",
        {
          type: "button",
          role: "menuitemradio",
          "aria-label": label,
          "aria-checked": group.value === value,
          onClick: () => group.onValueChange(value),
        },
        children,
      );
    },
    DropdownMenuLinkItem: ({
      children,
      render,
    }: {
      children: React.ReactNode;
      render: React.ReactElement<{ children?: React.ReactNode }>;
    }) => React.cloneElement(render, {}, children),
    DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick: () => void }) =>
      React.createElement("button", { type: "button", role: "menuitem", onClick }, children),
  };
});

let dom: JSDOM;
let container: HTMLElement;
let root: Root | undefined;

beforeEach(async () => {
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
  container = view.document.createElement("div");
  view.document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(createElement(UserMenu, { displayName: "Joni Mertoniemi" })));
});

afterEach(async () => {
  await act(async () => root?.unmount());
  dom.window.close();
  vi.unstubAllGlobals();
});

it("links the user menu to tune feed and hidden sources", () => {
  const trigger = container.querySelector<HTMLButtonElement>('[aria-label="User menu"]');
  assert(trigger, "User menu trigger must exist");
  expect(trigger.textContent).toContain("Joni");
  expect(trigger.textContent).not.toContain("Mertoniemi");
  expect(container.querySelector('a[href="/preferences/tune"]')?.textContent).toContain(
    "Tune feed",
  );
  expect(container.querySelector('a[href="/preferences/sources"]')?.textContent).toContain(
    "Sources",
  );
  expect(container.querySelector('a[href="/preferences/account"]')?.textContent).toContain(
    "Account",
  );
  expect(container.querySelector('a[href="/admin/sources"]')).toBeNull();
  expect(container.querySelector('a[href="/admin/metrics"]')).toBeNull();
  expect(container.querySelectorAll('[data-slot="separator"]')).toHaveLength(0);
});

it("shows source discovery only when the server-derived admin flag is true", async () => {
  await act(async () =>
    root?.render(createElement(UserMenu, { displayName: "Joni Mertoniemi", isAdmin: true })),
  );
  expect(container.querySelector('a[href="/admin/sources"]')?.textContent).toContain(
    "Source discovery",
  );
  expect(container.querySelector('a[href="/admin/metrics"]')?.textContent).toContain(
    "Usage metrics",
  );
  expect(container.querySelectorAll('[data-slot="separator"]')).toHaveLength(2);
});

it("submits the hidden sign-out form from the Log out item", async () => {
  const form = container.querySelector("form");
  assert(form, "Sign-out form must exist");
  const requestSubmit = vi.fn();
  form.requestSubmit = requestSubmit;
  const logout = [...container.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
    item.textContent?.includes("Log out"),
  );
  assert(logout, "Log out menu item must exist");
  await act(async () => logout.click());
  expect(requestSubmit).toHaveBeenCalledExactlyOnceWith();
});

it("shows the three theme options with System selected by default", () => {
  const items = [...container.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
  expect(items.map((item) => item.getAttribute("aria-label"))).toEqual([
    "Light theme",
    "Dark theme",
    "System theme",
  ]);
  expect(items.map((item) => item.getAttribute("aria-checked"))).toEqual([
    "false",
    "false",
    "true",
  ]);
});

it.each(["light", "dark", "system"])('reads the saved "%s" choice', async (choice) => {
  (dom.window as unknown as Window).localStorage.setItem("poimio-theme", choice);
  await act(async () => root?.render(null));
  await act(async () => root?.render(createElement(UserMenu, { displayName: "Joni" })));
  const checked = container.querySelector('[role="menuitemradio"][aria-checked="true"]');
  expect(checked?.getAttribute("aria-label")?.toLowerCase()).toBe(`${choice} theme`);
});

it("defaults to System for an invalid saved choice", async () => {
  (dom.window as unknown as Window).localStorage.setItem("poimio-theme", "invalid");
  await act(async () => root?.render(null));
  await act(async () => root?.render(createElement(UserMenu, { displayName: "Joni" })));
  expect(
    container
      .querySelector('[role="menuitemradio"][aria-checked="true"]')
      ?.getAttribute("aria-label"),
  ).toBe("System theme");
});

it("defaults to System when storage is unavailable", async () => {
  Object.defineProperty(dom.window, "localStorage", {
    get() {
      throw new Error("Storage unavailable");
    },
  });
  await act(async () => root?.render(null));
  await act(async () => root?.render(createElement(UserMenu, { displayName: "Joni" })));
  expect(
    container
      .querySelector('[role="menuitemradio"][aria-checked="true"]')
      ?.getAttribute("aria-label"),
  ).toBe("System theme");
});

it.each(["Light", "Dark", "System"])("selects %s and calls the theme setter", async (choice) => {
  const setter = vi.fn();
  (dom.window as unknown as Window).__poimioSetTheme = setter;
  const item = [...container.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find(
    (radio) => radio.getAttribute("aria-label") === `${choice} theme`,
  );
  assert(item, "Theme item must exist");
  await act(async () => item.click());
  expect(setter).toHaveBeenCalledExactlyOnceWith(choice.toLowerCase());
  expect(item.getAttribute("aria-checked")).toBe("true");
});
