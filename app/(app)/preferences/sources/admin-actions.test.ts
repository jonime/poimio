import { beforeEach, expect, it, vi } from "vitest";
import { generateDescription, removeSource, setSourceActive } from "./admin-actions";

const { admin, createClient, service, describeSource, revalidate } = vi.hoisted(() => ({
  admin: vi.fn(),
  createClient: vi.fn(),
  service: vi.fn(),
  describeSource: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/source-discovery-access", () => ({ getSourceDiscoveryAdminUserId: admin }));
vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: service }));
vi.mock("@/lib/source-descriptions", () => ({ describeExistingSource: describeSource }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));
const id = "123e4567-e89b-42d3-a456-426614174000";
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("OPENAI_API_KEY", "key");
  admin.mockResolvedValue("admin");
  service.mockReturnValue("service");
});
it("rejects non-admins without creating a service client", async () => {
  admin.mockResolvedValue(null);
  expect(await generateDescription(id)).toEqual({ ok: false, error: "not_found" });
  expect(service).not.toHaveBeenCalled();
});
it("generates and refreshes after verified authorization", async () => {
  expect(await generateDescription(id)).toEqual({ ok: true });
  expect(describeSource).toHaveBeenCalledWith("service", id, "key");
  expect(revalidate).toHaveBeenCalledWith("/preferences/sources");
});
it.each(["no_titles", "changed", "generation_failed"])("reports %s failures", async (code) => {
  describeSource.mockRejectedValue(new Error(code));
  expect(await generateDescription(id)).toEqual({ ok: false, error: code });
  expect(revalidate).not.toHaveBeenCalled();
});

it("does not deactivate a source for non-admins", async () => {
  admin.mockResolvedValue(null);
  expect(await setSourceActive(id, false)).toEqual({ ok: false, error: "not_found" });
  expect(service).not.toHaveBeenCalled();
});

it.each([true, false])("changes active state to %s for admins", async (active) => {
  const query = {
    update: vi.fn(),
    eq: vi.fn(),
    not: vi.fn(),
    select: vi.fn(),
    maybeSingle: vi.fn(),
  };
  query.update.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.not.mockReturnValue(query);
  query.select.mockReturnValue(query);
  query.maybeSingle.mockResolvedValue({ data: { id }, error: null });
  service.mockReturnValue({ from: () => query });
  expect(await setSourceActive(id, active)).toEqual({ ok: true });
  expect(query.update).toHaveBeenCalledWith({
    is_active: active,
    deactivated_at: active ? null : expect.any(String),
  });
  if (active) expect(query.not).toHaveBeenCalledWith("deactivated_at", "is", null);
});

it("only permits an authorized admin to invoke removal", async () => {
  admin.mockResolvedValueOnce(null);
  expect(await removeSource(id)).toEqual({ ok: false, error: "not_found" });
  expect(service).not.toHaveBeenCalled();
  const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
  service.mockReturnValue({ rpc });
  expect(await removeSource(id)).toEqual({ ok: true });
  expect(rpc).toHaveBeenCalledWith("remove_source", { p_source_id: id });
});

it("reports failed removal without refreshing", async () => {
  service.mockReturnValue({
    rpc: vi.fn().mockResolvedValue({ data: null, error: new Error("failed") }),
  });
  expect(await removeSource(id)).toEqual({ ok: false, error: "remove_failed" });
  expect(revalidate).not.toHaveBeenCalled();
});
