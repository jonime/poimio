// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import HistoryList from "@/app/(app)/history/history-list";
import LikedList from "@/app/(app)/liked/liked-list";
import { loadSimilarItems } from "@/app/feed/similar-actions";
import type { HistoryFeedItem, LikedFeedItem } from "@/lib/feed-ui";

vi.mock("@/app/feed/similar-actions", () => ({ loadSimilarItems: vi.fn() }));
vi.mock("@/app/feedback/actions", () => ({ clearFeedback: vi.fn(), setFeedback: vi.fn() }));
vi.mock("@/app/(app)/history/actions", () => ({ loadMoreHistory: vi.fn() }));
vi.mock("@/components/ui/dropdown-menu", async () => {
  const React = await import("react");
  const Context = React.createContext({ open: false, setOpen: (_open: boolean) => {} });
  return {
    DropdownMenu: ({ children }: { children: React.ReactNode }) => {
      const [open, setOpen] = React.useState(false);
      return <Context.Provider value={{ open, setOpen }}>{children}</Context.Provider>;
    },
    DropdownMenuTrigger: ({
      children,
      render,
    }: {
      children: React.ReactNode;
      render: React.ReactElement<{ onClick?: () => void }>;
    }) => {
      const menu = React.useContext(Context);
      return React.cloneElement(render, { onClick: () => menu.setOpen(!menu.open) }, children);
    },
    DropdownMenuContent: ({ children }: { children: React.ReactNode }) =>
      React.useContext(Context).open ? <div>{children}</div> : null,
    DropdownMenuGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DropdownMenuItem: ({
      children,
      onClick,
    }: {
      children: React.ReactNode;
      onClick: () => void;
    }) => {
      const menu = React.useContext(Context);
      return (
        <button
          type="button"
          onClick={() => {
            onClick();
            menu.setOpen(false);
          }}
        >
          {children}
        </button>
      );
    },
  };
});

const renderedAt = "2026-11-27T12:00:00Z";
const item: HistoryFeedItem = {
  id: "11111111-1111-4111-8111-111111111111",
  url: "https://example.com/anchor",
  title: "Anchor",
  summary: "Summary",
  summary_origin: "feed",
  type: "article",
  language: "en",
  thumbnail_url: null,
  published_at: renderedAt,
  source_id: "source",
  source_name: "Source",
  event_at: renderedAt,
  opened: true,
  seen: false,
  feedback_kind: null,
};
const liked: LikedFeedItem = { ...item, summary_origin: "feed", liked_at: renderedAt };
const result = {
  id: "result",
  url: "https://example.com/related",
  title: "Related",
  source_name: "Another",
  language: "fi" as const,
  type: "video" as const,
  published_at: renderedAt,
  similarity: 0.5,
};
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
async function clickMenu() {
  const trigger = container.querySelector<HTMLButtonElement>(
    '[aria-label="More actions for Anchor"]',
  );
  assert(trigger);
  await act(async () => trigger.click());
  const choice = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "More like this",
  );
  assert(choice);
  await act(async () => {
    choice.click();
    await Promise.resolve();
  });
  return trigger;
}

it.each(["liked", "history"])(
  "opens and closes independently on %s and focuses correctly",
  async (page) => {
    vi.mocked(loadSimilarItems).mockResolvedValue([result]);
    await act(async () =>
      root.render(
        page === "liked" ? (
          <LikedList items={[liked]} renderedAt={renderedAt} />
        ) : (
          <HistoryList initialItems={[item]} initialHasMore={false} renderedAt={renderedAt} />
        ),
      ),
    );
    const trigger = await clickMenu();
    const region = container.querySelector<HTMLElement>('[aria-label="More like Anchor"]');
    assert(region);
    expect(loadSimilarItems).toHaveBeenCalledExactlyOnceWith(item.id, []);
    expect(document.activeElement).toBe(region.querySelector("h3"));
    expect(region.textContent).toContain("Video");
    expect(region.textContent).toContain("Suomeksi");
    expect(region.querySelector("a")?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(region.querySelector("a")?.getAttribute("target")).toBe("_blank");
    const close = [...region.querySelectorAll("button")].find(
      (button) => button.textContent === "Close",
    );
    assert(close);
    await act(async () => close.click());
    expect(document.activeElement).toBe(trigger);
    expect(container.querySelector('[aria-label="More like Anchor"]')).toBeNull();
    await clickMenu();
    expect(loadSimilarItems).toHaveBeenCalledTimes(2);
    await clickMenu();
    expect(container.querySelector('[aria-label="More like Anchor"]')).toBeNull();
  },
);

it("shows loading, failure, retry and empty states and filters unsafe URLs", async () => {
  let reject: (reason: Error) => void = () => {};
  vi.mocked(loadSimilarItems).mockReturnValueOnce(
    new Promise((_, fail) => {
      reject = fail;
    }),
  );
  await act(async () => root.render(<LikedList items={[liked]} renderedAt={renderedAt} />));
  await clickMenu();
  expect(container.querySelector('[aria-label="Loading similar items"]')).not.toBeNull();
  await act(async () => {
    reject(new Error("failed"));
    await Promise.resolve();
  });
  expect(container.textContent).toContain("Could not load similar items.");
  vi.mocked(loadSimilarItems).mockResolvedValueOnce([]);
  const retry = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Try again",
  );
  assert(retry);
  await act(async () => {
    retry.click();
    await Promise.resolve();
  });
  expect(container.textContent).toContain("No similar items right now.");
  await clickMenu();
  vi.mocked(loadSimilarItems).mockResolvedValueOnce([
    { ...result, url: "javascript:alert(1)" },
    ...Array.from({ length: 5 }, (_, i) => ({ ...result, id: String(i), title: `Result ${i}` })),
  ]);
  await clickMenu();
  const region = container.querySelector<HTMLElement>('[aria-label="More like Anchor"]');
  assert(region);
  expect(region.querySelectorAll("a")).toHaveLength(4);
  expect(region.querySelector('[href^="javascript:"]')).toBeNull();
});
