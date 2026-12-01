import { JSDOM } from "jsdom";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { metricSections } from "@/lib/usage-metrics";
import { GET } from "./export/route";
import MetricsPage from "./page";

const { auth, userRpc, serviceRpc, createClient, createServiceRoleClient } = vi.hoisted(() => ({
  auth: { getClaims: vi.fn() },
  userRpc: vi.fn(),
  serviceRpc: vi.fn(),
  createClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

function fixture() {
  const sections: Record<string, Record<string, unknown>> = Object.fromEntries(
    Object.entries(metricSections).map(([section, names]) => [
      section,
      Object.fromEntries(
        names.map((name) => [
          name,
          section.startsWith("quick_clear_") ||
          section.startsWith("position_") ||
          section.startsWith("reason_")
            ? { suppressed: false, value: 0.25, denominator: 4, low_n: true, user_id: "secret" }
            : { suppressed: false, value: 4, item_id: "secret" },
        ]),
      ),
    ]),
  );
  const quickClear = sections.quick_clear_by_kind;
  const positionLiked = sections.position_liked;
  if (!quickClear || !positionLiked) throw new Error("Missing fixture section");
  quickClear.seen = { suppressed: true, value: null };
  positionLiked["31+"] = { suppressed: false, value: null, denominator: 0, low_n: true };
  return { suppressed: false, user_count_bucket: "3–4", sections, user_id: "secret" };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
  auth.getClaims.mockResolvedValue({ data: { claims: { sub: "admin" } }, error: null });
  userRpc.mockImplementation((name: string) =>
    Promise.resolve(
      name === "is_admin" ? { data: true, error: null } : { data: fixture(), error: null },
    ),
  );
  serviceRpc.mockResolvedValue({ data: fixture(), error: null });
  createClient.mockResolvedValue({ auth, rpc: userRpc });
  createServiceRoleClient.mockReturnValue({ rpc: serviceRpc });
});
afterEach(() => vi.useRealTimers());

async function renderPage(errors: unknown[] = []) {
  const stream = await renderToReadableStream(MetricsPage(), {
    onError: (error) => {
      errors.push(error);
    },
  });
  await stream.allReady;
  return new Response(stream).text();
}

describe("admin metrics page and export", () => {
  it.each([
    [
      { data: null, error: null },
      { data: true, error: null },
    ],
    [
      { data: { claims: { sub: "user" } }, error: new Error("claims") },
      { data: true, error: null },
    ],
    [
      { data: { claims: { sub: "user" } }, error: null },
      { data: false, error: null },
    ],
    [
      { data: { claims: { sub: "user" } }, error: null },
      { data: null, error: new Error("admin") },
    ],
  ])("fails closed before service-role access", async (claims, admin) => {
    auth.getClaims.mockResolvedValue(claims);
    userRpc.mockResolvedValue(admin);
    const errors: unknown[] = [];
    await renderPage(errors);
    expect(errors).toEqual([expect.objectContaining({ message: "NOT_FOUND" })]);
    expect((await GET()).status).toBe(404);
    expect(createServiceRoleClient).not.toHaveBeenCalled();
  });

  it("renders aggregates and exports the same sanitized values and metadata", async () => {
    const dom = new JSDOM(await renderPage());
    const body = dom.window.document.body.textContent ?? "";
    expect(body).toContain("Aggregate usage · 3–4 users");
    expect(body).toContain("2026-11-01 to 2026-12-01");
    expect(body).toContain("25.0% (n=4)");
    expect(body).toContain("few observations");
    expect(body).toContain("No data");
    expect(dom.window.document.body.textContent).toContain("—Suppressed");
    expect(dom.window.document.querySelector('a[href="/admin/metrics/export"]')).not.toBeNull();
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const data = await response.json();
    expect(data).toMatchObject({
      generated_at: "2026-12-01T12:00:00.000Z",
      window_days: 30,
      attribution_hours: 24,
      basis: "all_users",
      user_count_bucket: "3–4",
    });
    expect(data.sections.position_liked["1-5"]).toEqual({
      suppressed: false,
      value: 0.25,
      denominator: 4,
      low_n: true,
    });
    const expectedSections = JSON.parse(
      JSON.stringify(fixture().sections, (key, value) =>
        key === "user_id" || key === "item_id" ? undefined : value,
      ),
    );
    expect(data.sections).toEqual(expectedSections);
    expect(JSON.stringify(data)).not.toMatch(/secret|user_id|item_id/);
    expect(serviceRpc).toHaveBeenCalledWith("usage_metrics");
    const claimsOrder = auth.getClaims.mock.invocationCallOrder[0];
    const adminOrder = userRpc.mock.invocationCallOrder[0];
    const serviceOrder = createServiceRoleClient.mock.invocationCallOrder[0];
    if (claimsOrder === undefined || adminOrder === undefined || serviceOrder === undefined)
      throw new Error("Missing authorization call");
    expect(claimsOrder).toBeLessThan(adminOrder);
    expect(adminOrder).toBeLessThan(serviceOrder);
    dom.window.close();
  });

  it("uses only the admin's own metrics when cross-user results are suppressed", async () => {
    serviceRpc.mockResolvedValue({ data: { suppressed: true }, error: null });
    const dom = new JSDOM(await renderPage());
    expect(dom.window.document.body.textContent).toContain("Your own usage (fewer than 3 users)");
    const data = await (await GET()).json();
    expect(data.basis).toBe("own");
    expect(data.user_count_bucket).toBeNull();
    expect(userRpc).toHaveBeenCalledWith("usage_metrics");
    dom.window.close();
  });

  it("does not fall back to own metrics on a service error", async () => {
    serviceRpc.mockResolvedValue({ data: null, error: new Error("failed") });
    expect(await renderPage()).toContain("Usage metrics could not be loaded");
    expect((await GET()).status).toBe(500);
    expect(userRpc).not.toHaveBeenCalledWith("usage_metrics");
  });
});
