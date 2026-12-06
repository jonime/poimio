// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SEARCH_EMPTY_MESSAGE,
  SEARCH_LIMIT_MESSAGE,
  SEARCH_UNAVAILABLE_MESSAGE,
  type SearchItem,
  type SearchState,
} from "@/lib/search";
import { SearchForm } from "./search-form";

const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const mockGetClaims = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: mockGetClaims },
    from: () => ({
      select: () => {
        const filter = Object.assign(Promise.resolve({ count: 3, error: null }), {
          eq: () => filter,
          gte: () => filter,
        });
        return filter;
      },
    }),
  }),
}));

vi.mock("@/app/search/actions", () => ({
  searchItems: vi.fn(),
}));

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function submitQuery(query: string) {
  const input = container.querySelector<HTMLInputElement>("#search-query");
  const form = container.querySelector("form");
  if (!input || !form) throw new Error("Missing search form");
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, query);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

describe("SearchForm and SearchPage", () => {
  it("redirects to /login when unauthenticated", async () => {
    const { default: SearchPage } = await import("./page");
    mockGetClaims.mockResolvedValueOnce({ data: null, error: null });
    const element = SearchPage();
    const suspenseElement = (
      element.props.children as Array<{ props: { children: { type: () => Promise<unknown> } } }>
    )[1];
    if (!suspenseElement) throw new Error("Missing Suspense child");
    await expect(suspenseElement.props.children.type()).rejects.toThrow("NEXT_REDIRECT:/login");
  });

  it("shows remaining count on load, unavailable when null, and disables button while pending", async () => {
    await act(async () => root.render(<SearchForm initialRemaining={null} />));
    expect(container.textContent).toContain("Searches left in the last 24 hours: unavailable");

    let resolveAction!: (state: SearchState) => void;
    const action = vi.fn(
      () =>
        new Promise<SearchState>((resolve) => {
          resolveAction = resolve;
        }),
    );

    const urlBefore = window.location.href;
    await act(async () =>
      root.render(<SearchForm key="30" initialRemaining={30} action={action} />),
    );
    expect(container.textContent).toContain("30 searches left in the last 24 hours");

    const input = container.querySelector<HTMLInputElement>("#search-query");
    const form = container.querySelector("form");
    if (!input || !form) throw new Error("Missing search form");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "sähköautot");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const submitButton = container.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(submitButton?.disabled).toBe(true);
    expect(window.location.href).toBe(urlBefore);

    const items: SearchItem[] = [
      {
        id: "1",
        url: "https://example.com/ev",
        title: "Electric Cars",
        source_name: "TechCrunch",
        language: "en",
        type: "video",
        published_at: "2026-12-06T08:00:00Z",
        score: 0.7,
        feedback_kind: "like",
      },
      {
        id: "2",
        url: "https://example.com/fi",
        title: "Sähköauto",
        source_name: "Yle",
        language: "fi",
        type: "article",
        published_at: "2026-12-06T08:00:00Z",
        score: 0.6,
        feedback_kind: "seen",
      },
      {
        id: "3",
        url: "https://example.com/nope",
        title: "Disliked",
        source_name: "Yle",
        language: "fi",
        type: "article",
        published_at: "2026-12-06T08:00:00Z",
        score: 0.5,
        feedback_kind: "not_interested",
      },
      {
        id: "4",
        url: "javascript:alert(1)",
        title: "Unsafe",
        source_name: "Bad",
        language: "en",
        type: "article",
        published_at: "2026-12-06T08:00:00Z",
        score: 0.4,
        feedback_kind: null,
      },
    ];

    await act(async () => {
      resolveAction({
        status: "ok",
        items,
        remaining: 29,
        renderedAt: "2026-12-06T09:00:00Z",
        message: null,
      });
    });

    expect(submitButton?.disabled).toBe(false);
    expect(container.textContent).toContain("29 searches left in the last 24 hours");
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Found 4 results.");

    const links = [...container.querySelectorAll("ul a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/ev",
      "https://example.com/fi",
      "https://example.com/nope",
    ]);
    expect(container.textContent).toContain("Video");
    expect(container.textContent).toContain("In English");
    expect(container.textContent).toContain("Suomeksi");
    expect(container.textContent).toContain("Liked");
    expect(container.textContent).toContain("Seen");
    expect(container.textContent).not.toContain("Not interested");
  });

  it("renders empty, limit_reached, invalid_input, and unavailable with Try again", async () => {
    const action = vi
      .fn<(prev: SearchState, fd: FormData) => Promise<SearchState>>()
      .mockResolvedValueOnce({
        status: "ok",
        items: [],
        remaining: 28,
        renderedAt: "2026-12-06T09:00:00Z",
        message: null,
      })
      .mockResolvedValueOnce({
        status: "limit_reached",
        items: [],
        remaining: 0,
        renderedAt: null,
        message: SEARCH_LIMIT_MESSAGE,
      })
      .mockResolvedValueOnce({
        status: "unavailable",
        items: [],
        remaining: 27,
        renderedAt: null,
        message: SEARCH_UNAVAILABLE_MESSAGE,
      });

    await act(async () => root.render(<SearchForm initialRemaining={29} action={action} />));

    await submitQuery("empty");
    expect(container.textContent).toContain(SEARCH_EMPTY_MESSAGE);

    await submitQuery("limited");
    expect(container.textContent).toContain(SEARCH_LIMIT_MESSAGE);
    expect(container.textContent).toContain("0 searches left in the last 24 hours");

    await submitQuery("broken");
    expect(container.textContent).toContain(SEARCH_UNAVAILABLE_MESSAGE);
    expect(container.textContent).toContain("Try again");
  });
});
