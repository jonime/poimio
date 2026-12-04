import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "./actions";

const { auth, createClient, admin, createServiceRoleClient, redirect } = vi.hoisted(() => ({
  auth: { getUser: vi.fn(), signOut: vi.fn() },
  createClient: vi.fn(),
  admin: { deleteUser: vi.fn(), getUserById: vi.fn() },
  createServiceRoleClient: vi.fn(),
  redirect: vi.fn(() => {
    throw new Error("REDIRECT");
  }),
}));

vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient }));
vi.mock("next/navigation", () => ({ redirect }));

const user = { id: "user-a" };

beforeEach(() => {
  vi.resetAllMocks();
  createClient.mockResolvedValue({ auth });
  createServiceRoleClient.mockReturnValue({ auth: { admin } });
  auth.getUser.mockResolvedValue({ data: { user }, error: null });
  auth.signOut.mockResolvedValue({ error: null });
  admin.deleteUser.mockResolvedValue({ data: { user: null }, error: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("deleteAccount", () => {
  it.each(["delete", " DELETE", "DELETE ", ""])(
    "requires the exact confirmation before creating any client (%j)",
    async (confirmation) => {
      await expect(deleteAccount(confirmation)).resolves.toEqual({
        ok: false,
        error: "confirmation_required",
      });
      expect(createClient).not.toHaveBeenCalled();
      expect(createServiceRoleClient).not.toHaveBeenCalled();
    },
  );

  it("does not use the service role when verification fails", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: new Error("unauthorized") });

    await expect(deleteAccount("DELETE")).resolves.toEqual({
      ok: false,
      error: "not_signed_in",
    });
    expect(createServiceRoleClient).not.toHaveBeenCalled();
    expect(admin.deleteUser).not.toHaveBeenCalled();
  });

  it("returns delete_failed and keeps the session when the user still exists", async () => {
    admin.deleteUser.mockResolvedValue({ data: null, error: new Error("delete failed") });
    admin.getUserById.mockResolvedValue({ data: { user }, error: null });

    await expect(deleteAccount("DELETE")).resolves.toEqual({
      ok: false,
      error: "delete_failed",
    });
    expect(admin.getUserById).toHaveBeenCalledExactlyOnceWith(user.id);
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("treats a failed delete whose user is gone as committed", async () => {
    admin.deleteUser.mockResolvedValue({ data: null, error: new Error("network failed") });
    admin.getUserById.mockResolvedValue({
      data: { user: null },
      error: { status: 404, code: "user_not_found" },
    });

    await expect(deleteAccount("DELETE")).rejects.toThrow("REDIRECT");
    expect(admin.getUserById).toHaveBeenCalledExactlyOnceWith(user.id);
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(redirect).toHaveBeenCalledExactlyOnceWith("/?account=deleted");
  });

  it("returns delete_unconfirmed when the existence check fails", async () => {
    admin.deleteUser.mockRejectedValue(new Error("network failed"));
    admin.getUserById.mockRejectedValue(new Error("lookup failed"));

    await expect(deleteAccount("DELETE")).resolves.toEqual({
      ok: false,
      error: "delete_unconfirmed",
    });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("returns delete_unconfirmed for an inconclusive existence-check error", async () => {
    admin.deleteUser.mockRejectedValue(new Error("network failed"));
    admin.getUserById.mockResolvedValue({
      data: { user: null },
      error: { status: 500, code: "unexpected_failure" },
    });

    await expect(deleteAccount("DELETE")).resolves.toEqual({
      ok: false,
      error: "delete_unconfirmed",
    });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("expires the local session and redirects even when logout fails", async () => {
    auth.signOut.mockResolvedValue({ error: new Error("logout failed") });

    await expect(deleteAccount("DELETE")).rejects.toThrow("REDIRECT");
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(redirect).toHaveBeenCalledExactlyOnceWith("/?account=deleted");
  });

  it("redirects when local logout throws after a committed deletion", async () => {
    auth.signOut.mockRejectedValue(new Error("logout failed"));

    await expect(deleteAccount("DELETE")).rejects.toThrow("REDIRECT");
    expect(redirect).toHaveBeenCalledExactlyOnceWith("/?account=deleted");
  });

  it("reconciles a timed-out deletion by checking the authorized user ID", async () => {
    vi.useFakeTimers();
    admin.deleteUser.mockReturnValue(new Promise(() => {}));
    admin.getUserById.mockResolvedValue({ data: { user }, error: null });

    const result = deleteAccount("DELETE");
    await vi.advanceTimersByTimeAsync(10_000);

    await expect(result).resolves.toEqual({ ok: false, error: "delete_failed" });
    expect(admin.getUserById).toHaveBeenCalledExactlyOnceWith(user.id);
  });

  it("does not swallow the redirect control-flow exception", async () => {
    await expect(deleteAccount("DELETE")).rejects.toThrow("REDIRECT");
    expect(admin.deleteUser).toHaveBeenCalledExactlyOnceWith(user.id);
  });
});
