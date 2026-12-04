import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

it("supports keyboard navigation and selection of radio items", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "http://localhost:3001",
  });
  const view = dom.window as unknown as Window & typeof globalThis;
  const requestFrame = (callback: FrameRequestCallback) =>
    setTimeout(() => callback(Date.now()), 0);
  for (const [name, value] of Object.entries({
    window: view,
    document: view.document,
    navigator: view.navigator,
    HTMLElement: view.HTMLElement,
    Element: view.Element,
    Node: view.Node,
    MutationObserver: view.MutationObserver,
    getComputedStyle: view.getComputedStyle.bind(view),
    requestAnimationFrame: requestFrame,
    cancelAnimationFrame: clearTimeout,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    vi.stubGlobal(name, value);

  const {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
  } = await import("./dropdown-menu");

  const container = view.document.createElement("div");
  view.document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <DropdownMenu>
          <DropdownMenuTrigger>Open</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuGroup>
              <DropdownMenuLabel>Theme</DropdownMenuLabel>
              <DropdownMenuRadioGroup defaultValue="system">
                <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>,
      ),
    );
    const trigger = container.querySelector("button");
    assert(trigger);
    await act(async () => {
      trigger.focus();
      trigger.dispatchEvent(new view.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    const light = view.document.querySelector<HTMLElement>('[role="menuitemradio"]');
    assert(light);
    expect(view.document.activeElement).toBe(light);
    await act(async () => {
      light.dispatchEvent(new view.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    const dark = view.document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')[1];
    assert(dark);
    expect(view.document.activeElement).toBe(dark);
    await act(async () => {
      dark.dispatchEvent(new view.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(dark.getAttribute("aria-checked")).toBe("true");
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    vi.unstubAllGlobals();
  }
});
