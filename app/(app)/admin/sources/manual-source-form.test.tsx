// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ManualSourceForm } from "./manual-source-form";

const mocks = vi.hoisted(() => ({
  preview: vi.fn(),
  submit: vi.fn(),
  approve: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("./actions", () => ({
  decideCandidate: mocks.approve,
  previewManualSource: mocks.preview,
  submitManualSource: mocks.submit,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it("previews a URL and submits the confirmed feed", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const view = window;
  const container = view.document.createElement("div");
  view.document.body.append(container);
  const root = createRoot(container);
  mocks.preview.mockResolvedValue({
    ok: true,
    source: {
      feedUrl: "https://example.com/feed",
      siteUrl: "https://example.com",
      name: "Example",
      language: "en",
      kind: "rss",
      sampleTitles: [],
    },
  });
  mocks.submit.mockResolvedValue({ ok: true, candidateId: "candidate" });
  mocks.approve
    .mockResolvedValueOnce({ ok: false, error: "decision_failed" })
    .mockResolvedValueOnce({ ok: true, status: "approved" });
  await act(async () => root.render(createElement(ManualSourceForm)));
  const input = container.querySelector<HTMLInputElement>("#source-url");
  if (!input) throw new Error("URL input missing");
  await act(async () => {
    Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype, "value")?.set?.call(
      input,
      "https://example.com",
    );
    input.dispatchEvent(new view.Event("input", { bubbles: true }));
  });
  const find = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Find feed",
  );
  if (!find) throw new Error("Find feed missing");
  await act(async () => find.click());
  expect(mocks.preview).toHaveBeenCalledWith("https://example.com");
  expect(container.textContent).toContain("https://example.com/feed");
  const submit = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Submit for review",
  );
  if (!submit) throw new Error("Submit missing");
  await act(async () => submit.click());
  expect(mocks.submit).toHaveBeenCalledWith(
    "https://example.com",
    "Example",
    "en",
    "https://example.com/feed",
  );
  expect(container.textContent).toContain("Source ready for approval.");
  const approve = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Approve and add",
  );
  if (!approve) throw new Error("Approve missing");
  await act(async () => approve.click());
  expect(mocks.approve).toHaveBeenCalledWith("candidate", "approve");
  expect(container.textContent).toContain("Could not approve this source.");
  await act(async () => approve.click());
  expect(container.textContent).toContain("Source added.");
  await act(async () => root.unmount());
});
