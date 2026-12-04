import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountDeletedNotice } from "./account-deleted-notice";

describe("AccountDeletedNotice", () => {
  let dom: JSDOM;
  let view: Window & typeof globalThis;
  let root: ReturnType<typeof createRoot>;
  let container: HTMLElement;

  beforeEach(() => {
    dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "http://localhost/?account=deleted&keep=yes#feed",
    });
    view = dom.window as unknown as Window & typeof globalThis;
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
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    vi.unstubAllGlobals();
  });

  it("shows once and removes only the deletion parameter from the URL", async () => {
    const replaceState = vi.spyOn(view.history, "replaceState");
    await act(async () => root.render(createElement(AccountDeletedNotice, { show: true })));

    expect(container.textContent).toContain(
      "Your account and personal feed data were deleted from the service.",
    );
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, "", "/?keep=yes#feed");
    expect(view.location.search).toBe("?keep=yes");
  });

  it("is absent when the URL does not request the notice", async () => {
    const replaceState = vi.spyOn(view.history, "replaceState");
    await act(async () => root.render(createElement(AccountDeletedNotice, { show: false })));

    expect(container.textContent).toBe("");
    expect(replaceState).not.toHaveBeenCalled();
  });
});
