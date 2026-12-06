import { beforeEach, describe, expect, it, vi } from "vitest";
import { previewManualSource, submitManualSource } from "./actions";

const mocks = vi.hoisted(() => ({
  claims: vi.fn(),
  admin: vi.fn(),
  createClient: vi.fn(),
  service: vi.fn(),
  discover: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  limit: vi.fn(),
  insert: vi.fn(),
  single: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: mocks.service }));
vi.mock("@/lib/manual-source-discovery", () => ({ discoverManualSource: mocks.discover }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
const source = {
  feedUrl: "https://example.com/feed",
  siteUrl: "https://example.com",
  name: "Example",
  language: "en",
  kind: "rss",
  sampleTitles: [],
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.claims.mockResolvedValue({ data: { claims: { sub: "admin" } }, error: null });
  mocks.admin.mockResolvedValue({ data: true, error: null });
  mocks.createClient.mockResolvedValue({ auth: { getClaims: mocks.claims }, rpc: mocks.admin });
  mocks.service.mockReturnValue({ from: mocks.from });
  mocks.from.mockReturnValue({ select: mocks.select, insert: mocks.insert });
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockReturnValue({ limit: mocks.limit });
  mocks.limit.mockResolvedValue({ data: [], error: null });
  mocks.insert.mockReturnValue({ select: () => ({ single: mocks.single }) });
  mocks.single.mockResolvedValue({ data: { id: "candidate" }, error: null });
  mocks.discover.mockResolvedValue(source);
});
describe("manual candidate actions", () => {
  it("rejects non-admin users before a fetch or service role access", async () => {
    mocks.admin.mockResolvedValue({ data: false, error: null });
    expect(await previewManualSource("https://example.com")).toEqual({
      ok: false,
      error: "not_found",
    });
    expect(
      await submitManualSource("https://example.com", "Example", "en", source.feedUrl),
    ).toEqual({ ok: false, error: "not_found" });
    expect(mocks.discover).not.toHaveBeenCalled();
    expect(mocks.service).not.toHaveBeenCalled();
  });
  it("returns known sources without creating a candidate", async () => {
    mocks.limit.mockResolvedValue({ data: [{ id: "existing" }], error: null });
    expect(await previewManualSource("https://example.com")).toEqual({
      ok: false,
      error: "already_known",
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("revalidates the feed, checks that the preview matches, and saves the confirmed details", async () => {
    expect(
      await submitManualSource("https://example.com", " Edited ", "fi", source.feedUrl),
    ).toEqual({ ok: true, candidateId: "candidate" });
    expect(mocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: "manual",
        name: "Edited",
        language: "fi",
        feed_url: source.feedUrl,
      }),
    );
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/sources");
    mocks.insert.mockClear();
    expect(
      await submitManualSource("https://example.com", "Edited", "fi", "https://other.example/feed"),
    ).toEqual({ ok: false, error: "discovery_failed" });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("reports duplicate candidates on insertion", async () => {
    mocks.single.mockResolvedValue({ error: { code: "23505" } });
    expect(
      await submitManualSource("https://example.com", "Example", "en", source.feedUrl),
    ).toEqual({ ok: false, error: "already_known" });
  });
});
