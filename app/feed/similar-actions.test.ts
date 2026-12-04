import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadSimilarItems } from "./similar-actions";

const { createClient, getClaims, rpc } = vi.hoisted(() => ({
  createClient: vi.fn(),
  getClaims: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient }));
const id = "123e4567-e89b-42d3-a456-426614174000";

beforeEach(() => {
  vi.resetAllMocks();
  createClient.mockResolvedValue({ auth: { getClaims }, rpc });
  getClaims.mockResolvedValue({ data: { claims: { sub: "user" } }, error: null });
  rpc.mockResolvedValue({ data: [], error: null });
});

describe("loadSimilarItems", () => {
  it("rejects missing or unverified claims without an RPC", async () => {
    for (const result of [
      { data: null, error: null },
      { data: { claims: {} }, error: null },
      { data: { claims: { sub: "user" } }, error: new Error("bad signature") },
    ]) {
      getClaims.mockResolvedValueOnce(result);
      await expect(loadSimilarItems(id, [])).rejects.toThrow("Authentication required.");
    }
    expect(rpc).not.toHaveBeenCalled();
  });
  it("rejects invalid IDs and more than 20 exclusions without an RPC", async () => {
    await expect(loadSimilarItems("invalid", [])).rejects.toThrow("Invalid item IDs.");
    await expect(loadSimilarItems(id, ["invalid"])).rejects.toThrow("Invalid item IDs.");
    await expect(loadSimilarItems(id, Array(21).fill(id))).rejects.toThrow("Invalid item IDs.");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("uses the authenticated client and returns results", async () => {
    const items = [{ id }];
    rpc.mockResolvedValueOnce({ data: items, error: null });
    await expect(loadSimilarItems(id, [id])).resolves.toEqual(items);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("get_similar_items", {
      p_item_id: id,
      p_limit: 5,
      p_exclude_ids: [id],
    });
  });
  it("does not expose RPC errors", async () => {
    rpc.mockResolvedValueOnce({ error: new Error("secret details") });
    await expect(loadSimilarItems(id, [])).rejects.toThrow("Could not load similar items.");
    rpc.mockRejectedValueOnce(new Error("secret details"));
    await expect(loadSimilarItems(id, [])).rejects.toThrow("Could not load similar items.");
  });
});
