// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeleteAccountDialog } from "./delete-account-dialog";

const { deleteAccount } = vi.hoisted(() => ({ deleteAccount: vi.fn() }));

vi.mock("./actions", () => ({ deleteAccount }));
vi.mock("@/components/ui/input", async () => {
  const React = await import("react");
  return {
    Input: (props: React.InputHTMLAttributes<HTMLInputElement>) =>
      React.createElement("input", props),
  };
});
vi.mock("@/components/ui/alert-dialog", async () => {
  const React = await import("react");
  const ButtonAction = (props: React.ButtonHTMLAttributes<HTMLButtonElement>) =>
    React.createElement("button", { type: "button", ...props });
  return {
    AlertDialog: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    AlertDialogTrigger: ({
      render,
    }: {
      render: React.ReactElement<{ children?: React.ReactNode }>;
    }) => render,
    AlertDialogContent: ({ children }: { children: React.ReactNode }) =>
      React.createElement("section", { role: "alertdialog" }, children),
    AlertDialogHeader: ({ children }: { children: React.ReactNode }) =>
      React.createElement("header", null, children),
    AlertDialogMedia: ({ children }: { children: React.ReactNode }) =>
      React.createElement("div", null, children),
    AlertDialogTitle: ({ children }: { children: React.ReactNode }) =>
      React.createElement("h2", null, children),
    AlertDialogDescription: ({ children }: { children: React.ReactNode }) =>
      React.createElement("p", null, children),
    AlertDialogFooter: ({ children }: { children: React.ReactNode }) =>
      React.createElement("footer", null, children),
    AlertDialogCancel: ButtonAction,
    AlertDialogAction: ButtonAction,
  };
});

let container: HTMLElement;
let root: Root;

beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(DeleteAccountDialog)));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

function confirmationInput() {
  const input = container.querySelector<HTMLInputElement>("#delete-account-confirmation");
  assert(input, "Confirmation input must exist");
  return input;
}

function actionButton() {
  return [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.includes("Delete my account") && button.closest("footer"),
  );
}

async function enterConfirmation(value: string) {
  const input = confirmationInput();
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("DeleteAccountDialog", () => {
  it("enables deletion only for the exact confirmation and calls the action", async () => {
    const button = actionButton();
    assert(button, "Delete action must exist");
    expect(button.disabled).toBe(true);

    await enterConfirmation("delete");
    expect(button.disabled).toBe(true);
    await enterConfirmation("DELETE ");
    expect(button.disabled).toBe(true);
    await enterConfirmation("DELETE");
    expect(button.disabled).toBe(false);

    deleteAccount.mockResolvedValue({ ok: false, error: "delete_failed" });
    await act(async () => button.click());
    expect(deleteAccount).toHaveBeenCalledExactlyOnceWith("DELETE");
  });

  it("shows pending state while deletion is running", async () => {
    deleteAccount.mockReturnValue(new Promise(() => {}));
    await enterConfirmation("DELETE");
    const button = actionButton();
    assert(button, "Delete action must exist");

    await act(async () => button.click());
    expect(container.textContent).toContain("Deleting...");
    expect(button.disabled).toBe(true);
    expect(confirmationInput().disabled).toBe(true);
  });

  it.each([
    ["confirmation_required", "Enter DELETE exactly to continue."],
    ["not_signed_in", "Your session has ended."],
    ["delete_failed", "It is unchanged; please try again."],
    ["delete_unconfirmed", "We could not confirm the deletion."],
  ])("shows the %s result", async (error, message) => {
    deleteAccount.mockResolvedValue({ ok: false, error });
    await enterConfirmation("DELETE");
    const button = actionButton();
    assert(button, "Delete action must exist");

    await act(async () => button.click());
    expect(container.textContent).toContain(message);
  });
});
