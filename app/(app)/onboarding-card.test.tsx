/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingCard } from "./onboarding-card.tsx";

const { saveOnboardingTopics, dismissOnboarding } = vi.hoisted(() => ({
  saveOnboardingTopics: vi.fn(),
  dismissOnboarding: vi.fn(),
}));

vi.mock("../feed/onboarding-actions", () => ({ saveOnboardingTopics, dismissOnboarding }));

const topics = [
  { id: "one", label: "One" },
  { id: "two", label: "Two" },
  { id: "three", label: "Three" },
  { id: "four", label: "Four" },
  { id: "five", label: "Five" },
  { id: "six", label: "Six" },
];

let root: Root | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  saveOnboardingTopics.mockResolvedValue({ ok: true, saved: 1 });
  dismissOnboarding.mockResolvedValue({ ok: true });
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

function renderCard() {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(<OnboardingCard topics={topics} />);
  });
  return container;
}

function button(container: HTMLElement, name: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((entry) =>
    entry.textContent?.includes(name),
  );
  if (!found) throw new Error(`missing ${name}`);
  return found;
}

describe("onboarding card", () => {
  it("limits selection to five topics and shows save errors", async () => {
    const container = renderCard();
    expect(container.textContent).toContain("What are you interested in?");
    expect(button(container, "Show my feed").disabled).toBe(true);

    for (const label of ["One", "Two", "Three", "Four", "Five", "Six"]) {
      act(() => button(container, label).click());
    }
    expect(button(container, "Six").getAttribute("aria-pressed")).not.toBe("true");
    expect(button(container, "One").getAttribute("aria-pressed")).toBe("true");

    saveOnboardingTopics.mockResolvedValueOnce({
      ok: false,
      error: "limit_reached",
      message: "You can have at most 20 preferences. Delete one to add more.",
    });
    await act(async () => {
      button(container, "Show my feed").click();
    });
    expect(saveOnboardingTopics).toHaveBeenCalledWith(["one", "two", "three", "four", "five"]);
    expect(container.textContent).toContain("You can have at most 20 preferences.");
    expect(button(container, "Show my feed").disabled).toBe(false);
  });

  it("shows a pending state while saving and dismissing", async () => {
    const container = renderCard();
    let resolveSave: (value: { ok: true; saved: number }) => void = () => undefined;
    saveOnboardingTopics.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
    );
    act(() => button(container, "One").click());
    act(() => button(container, "Show my feed").click());
    expect(button(container, "Show my feed").disabled).toBe(true);
    expect(button(container, "Not now").disabled).toBe(true);
    expect(container.querySelector("[data-slot=spinner]")).not.toBeNull();

    await act(async () => {
      resolveSave({ ok: true, saved: 1 });
    });

    let resolveDismiss: (value: { ok: true }) => void = () => undefined;
    dismissOnboarding.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDismiss = resolve;
      }),
    );
    act(() => button(container, "Not now").click());
    expect(button(container, "Not now").disabled).toBe(true);
    await act(async () => {
      resolveDismiss({ ok: true });
    });
  });
});
