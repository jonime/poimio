import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AccountPage from "./page";

const { auth, createClient, rpc, redirect } = vi.hoisted(() => ({
  auth: { getClaims: vi.fn(), getUser: vi.fn() },
  createClient: vi.fn(),
  rpc: vi.fn(),
  redirect: vi.fn(() => {
    throw new Error("REDIRECT");
  }),
}));

vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("./delete-account-dialog", () => ({
  DeleteAccountDialog: () => createElement("button", { type: "button" }, "Delete my account"),
}));

beforeEach(() => {
  vi.resetAllMocks();
  createClient.mockResolvedValue({ auth, rpc });
  auth.getClaims.mockResolvedValue({
    data: { claims: { sub: "user-a" } },
    error: null,
  });
  auth.getUser.mockResolvedValue({
    data: {
      user: {
        id: "user-a",
        email: "person@example.test",
        created_at: "2026-01-03T12:00:00.000Z",
      },
    },
    error: null,
  });
  rpc.mockResolvedValue({ data: false, error: null });
});

async function html(error?: string) {
  const stream = await renderToReadableStream(
    AccountPage({ searchParams: Promise.resolve(error ? { error } : {}) }),
  );
  await stream.allReady;
  return new Response(stream).text();
}

describe("account page", () => {
  it("shows account details, export, Google connections, and deletion controls", async () => {
    const body = await html();

    expect(body).toContain("Account");
    expect(body).toContain("person@example.test");
    expect(body).toContain("3 January 2026");
    expect(body).toContain('href="/preferences/account/export"');
    expect(body).toContain("Download my data");
    expect(body).toContain("Delete my account");
    expect(body).toContain("https://myaccount.google.com/connections");
    expect(body).not.toContain("You will lose admin access");
    expect(body).not.toContain("Trial account");
    expect(body).not.toContain("Connect Google to keep your data");
  });

  it("shows verified trial status and the fixed deletion date without Google connections", async () => {
    auth.getClaims.mockResolvedValue({
      data: { claims: { sub: "user-a", is_anonymous: true } },
      error: null,
    });
    const body = await html();
    expect(body).toContain("Trial account");
    expect(body).toContain("2 February 2026");
    expect(body).toContain("Connect Google to keep your data");
    expect(body).not.toContain("person@example.test");
    expect(body).not.toContain("https://myaccount.google.com/connections");
    expect(body).not.toContain("Deleting Poimio does not revoke");
  });

  it("shows connection errors on the account page", async () => {
    expect(await html("link-exists")).toContain("trial data will not be merged");
    expect(await html("link-failed")).toContain("Google connection could not be completed.");
    expect(await html("provider-details")).not.toContain("provider-details");
  });

  it("shows the admin warning only when is_admin is true", async () => {
    rpc.mockResolvedValue({ data: true, error: null });

    expect(await html()).toContain(
      "You will lose admin access. Another admin can be added with SQL.",
    );
  });

  it("redirects home when claims are missing or do not match getUser", async () => {
    auth.getClaims.mockResolvedValue({ data: { claims: {} }, error: null });
    const missingErrors: unknown[] = [];
    const missingStream = await renderToReadableStream(
      AccountPage({ searchParams: Promise.resolve({}) }),
      {
        onError: (error) => {
          missingErrors.push(error);
        },
      },
    );
    await missingStream.allReady;
    await new Response(missingStream).text();
    expect(missingErrors).toEqual([expect.objectContaining({ message: "REDIRECT" })]);
    expect(auth.getUser).not.toHaveBeenCalled();

    auth.getClaims.mockResolvedValue({ data: { claims: { sub: "user-a" } }, error: null });
    auth.getUser.mockResolvedValue({
      data: {
        user: {
          id: "user-b",
          email: "other@example.test",
          created_at: "2026-01-03T12:00:00.000Z",
        },
      },
      error: null,
    });
    const mismatchErrors: unknown[] = [];
    const mismatchStream = await renderToReadableStream(
      AccountPage({ searchParams: Promise.resolve({}) }),
      {
        onError: (error) => {
          mismatchErrors.push(error);
        },
      },
    );
    await mismatchStream.allReady;
    await new Response(mismatchStream).text();
    expect(mismatchErrors).toEqual([expect.objectContaining({ message: "REDIRECT" })]);
    expect(rpc).not.toHaveBeenCalled();
  });
});
