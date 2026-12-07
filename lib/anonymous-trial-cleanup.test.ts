import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupExpiredTrials } from "./anonymous-trial-cleanup";

const rpc = vi.fn();
const getUserById = vi.fn();
const deleteUser = vi.fn();
const client = { rpc, auth: { admin: { getUserById, deleteUser } } } as unknown as SupabaseClient;

describe("expired trial cleanup", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    rpc.mockResolvedValue({
      data: [{ id: "old" }, { id: "upgraded" }, { id: "recent" }],
      error: null,
    });
    getUserById.mockImplementation(async (id: string) => ({
      data: {
        user: {
          is_anonymous: id !== "upgraded",
          created_at: id === "recent" ? new Date().toISOString() : "2020-01-01T00:00:00Z",
        },
      },
      error: null,
    }));
    deleteUser.mockResolvedValue({ error: null });
  });

  it("rechecks each candidate and deletes only still-expired trials", async () => {
    await cleanupExpiredTrials(client);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("expired_anonymous_user_ids");
    expect(getUserById).toHaveBeenCalledTimes(3);
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith("old");
  });

  it("continues when a candidate was already removed", async () => {
    getUserById.mockResolvedValueOnce({ data: { user: null }, error: { status: 404 } });
    await cleanupExpiredTrials(client);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("does not delete if a user's age cannot be established", async () => {
    getUserById.mockResolvedValueOnce({
      data: { user: { is_anonymous: true, created_at: "invalid" } },
      error: null,
    });
    await cleanupExpiredTrials(client);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("reports failures without exposing provider details", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new Error("private") });
    await expect(cleanupExpiredTrials(client)).rejects.toThrow(
      "Could not find expired trial accounts",
    );
    getUserById.mockResolvedValueOnce({ data: { user: null }, error: { status: 500 } });
    await expect(cleanupExpiredTrials(client)).rejects.toThrow(
      "Could not check an expired trial account",
    );
    deleteUser.mockResolvedValueOnce({ error: { status: 500 } });
    await expect(cleanupExpiredTrials(client)).rejects.toThrow(
      "Could not delete an expired trial account",
    );
  });
});
