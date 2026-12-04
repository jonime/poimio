import { describe, expect, it, vi } from "vitest";
import {
  dismissOnboardingForUser,
  MAX_ONBOARDING_PICKS,
  nextOnboardingSelection,
  ONBOARDING_DISMISSED_COOKIE,
  type OnboardingServiceClient,
  type OnboardingUserClient,
  onboardingPreferenceId,
  type PreferenceInsert,
  saveOnboardingTopicsForUser,
} from "./onboarding.ts";
import { onboardingCatalog } from "./onboarding-catalog.ts";

const userId = "11111111-1111-4111-8111-111111111111";
const topicId = onboardingCatalog().topics[0]?.id ?? "";

function claims(sub: string | null, error = false) {
  return vi.fn(async () => ({
    data: sub ? { claims: { sub } } : null,
    error: error ? { message: "invalid" } : null,
  }));
}

function userClient(options?: {
  sub?: string | null;
  error?: boolean;
  rows?: Array<{ id: string; direction: string }> | null;
  readError?: boolean;
}): OnboardingUserClient {
  return {
    auth: { getClaims: claims(options?.sub === undefined ? userId : options.sub, options?.error) },
    from: () => ({
      select: () => ({
        in: async () => ({
          data: options?.readError ? null : (options?.rows ?? []),
          error: options?.readError ? { message: "read failed" } : null,
        }),
      }),
    }),
  };
}

function serviceClient(result: { error: { code?: string; message: string } | null }): {
  client: OnboardingServiceClient;
  rows: PreferenceInsert[];
} {
  const rows: PreferenceInsert[] = [];
  return {
    rows,
    client: {
      from: () => ({
        upsert: async (inserted) => {
          rows.push(...inserted);
          return result;
        },
      }),
    },
  };
}

describe("onboarding topic saves", () => {
  it("builds a stable version-5 id from the user and topic", () => {
    const id = onboardingPreferenceId(userId, topicId);
    expect(id).toBe(onboardingPreferenceId(userId, topicId));
    expect(id[14]).toBe("5");
    expect("89ab").toContain(id[19]);
    expect(onboardingPreferenceId(userId, "other")).not.toBe(id);
  });

  it("keeps at most five selected topics", () => {
    const current = ["a", "b", "c", "d", "e"];
    expect(nextOnboardingSelection(current, [...current, "f"])).toEqual(current);
    expect(nextOnboardingSelection(["a"], ["a", "b"])).toEqual(["a", "b"]);
    expect(MAX_ONBOARDING_PICKS).toBe(5);
  });

  it("does not read or write without verified claims", async () => {
    const createServiceClient = vi.fn();
    const from = vi.fn();
    const result = await saveOnboardingTopicsForUser({
      topicIds: [topicId],
      userClient: { auth: { getClaims: claims(null) }, from },
      createServiceClient,
    });
    expect(result).toEqual({
      ok: false,
      error: "unauthenticated",
      message: "Authentication required.",
    });
    expect(from).not.toHaveBeenCalled();
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("rejects invalid topic input before creating a service client", async () => {
    const createServiceClient = vi.fn();
    const from = vi.fn();
    const result = await saveOnboardingTopicsForUser({
      topicIds: [topicId, topicId],
      userClient: { ...userClient(), from },
      createServiceClient,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("invalid_input");
    expect(from).not.toHaveBeenCalled();
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("inserts catalog values with deterministic ids and reports the rows present", async () => {
    const topic = onboardingCatalog().topics[0];
    if (!topic) throw new Error("missing topic");
    const service = serviceClient({ error: null });
    const id = onboardingPreferenceId(userId, topic.id);
    const result = await saveOnboardingTopicsForUser({
      topicIds: [topic.id],
      userClient: userClient({ rows: [{ id, direction: "more" }] }),
      createServiceClient: () => service.client,
    });
    expect(result).toEqual({ ok: true, saved: 1 });
    expect(service.rows).toEqual([
      {
        id,
        user_id: userId,
        label: topic.label,
        direction: "more",
        description_fi: topic.description_fi,
        description_en: topic.description_en,
        embedding_fi: `[${topic.embedding_fi.join(",")}]`,
        embedding_en: `[${topic.embedding_en.join(",")}]`,
        embedding_model: onboardingCatalog().embedding_model,
      },
    ]);
  });

  it("treats a replay, including one blocked by the cap, as success", async () => {
    const topic = onboardingCatalog().topics[0];
    if (!topic) throw new Error("missing topic");
    const id = onboardingPreferenceId(userId, topic.id);
    const result = await saveOnboardingTopicsForUser({
      topicIds: [topic.id],
      userClient: userClient({ rows: [{ id, direction: "more" }] }),
      createServiceClient: () =>
        serviceClient({
          error: { code: "23514", message: "A user can have at most 20 active preferences" },
        }).client,
    });
    expect(result).toEqual({ ok: true, saved: 1 });
  });

  it("returns flipped when a selected topic was changed to less", async () => {
    const topic = onboardingCatalog().topics[0];
    if (!topic) throw new Error("missing topic");
    const result = await saveOnboardingTopicsForUser({
      topicIds: [topic.id],
      userClient: userClient({
        rows: [{ id: onboardingPreferenceId(userId, topic.id), direction: "less" }],
      }),
      createServiceClient: () => serviceClient({ error: { code: "23514", message: "cap" } }).client,
    });
    expect(result).toMatchObject({ ok: false, error: "flipped" });
  });

  it("returns the cap only when the selected rows are not already saved", async () => {
    const topic = onboardingCatalog().topics[0];
    if (!topic) throw new Error("missing topic");
    const result = await saveOnboardingTopicsForUser({
      topicIds: [topic.id],
      userClient: userClient({ rows: [] }),
      createServiceClient: () =>
        serviceClient({
          error: { code: "23514", message: "A user can have at most 20 active preferences" },
        }).client,
    });
    expect(result).toMatchObject({ ok: false, error: "limit_reached" });
  });

  it("returns save_failed for other insert errors and failed re-reads", async () => {
    const topic = onboardingCatalog().topics[0];
    if (!topic) throw new Error("missing topic");
    const other = await saveOnboardingTopicsForUser({
      topicIds: [topic.id],
      userClient: userClient({ rows: [] }),
      createServiceClient: () =>
        serviceClient({ error: { code: "08000", message: "down" } }).client,
    });
    const unread = await saveOnboardingTopicsForUser({
      topicIds: [topic.id],
      userClient: userClient({ readError: true }),
      createServiceClient: () => serviceClient({ error: null }).client,
    });
    expect(other).toMatchObject({ ok: false, error: "save_failed" });
    expect(unread).toMatchObject({ ok: false, error: "save_failed" });
  });

  it("leaves one row when two saves target the same topic", async () => {
    const topic = onboardingCatalog().topics[0];
    if (!topic) throw new Error("missing topic");
    const id = onboardingPreferenceId(userId, topic.id);
    const stored = new Map<string, string>();
    const client: OnboardingServiceClient = {
      from: () => ({
        upsert: async (rows) => {
          for (const row of rows) stored.set(row.id, row.direction);
          return { error: null };
        },
      }),
    };
    const reader = userClient({ rows: [{ id, direction: "more" }] });
    const [first, second] = await Promise.all([
      saveOnboardingTopicsForUser({
        topicIds: [topic.id],
        userClient: reader,
        createServiceClient: () => client,
      }),
      saveOnboardingTopicsForUser({
        topicIds: [topic.id],
        userClient: reader,
        createServiceClient: () => client,
      }),
    ]);
    expect(first).toEqual({ ok: true, saved: 1 });
    expect(second).toEqual({ ok: true, saved: 1 });
    expect([...stored.keys()]).toEqual([id]);
  });

  it("sets a host-only session cookie only after the user is verified", async () => {
    const setCookie = vi.fn();
    const denied = await dismissOnboardingForUser({
      userClient: { auth: { getClaims: claims(null) } },
      secure: false,
      setCookie,
    });
    expect(denied.ok).toBe(false);
    expect(setCookie).not.toHaveBeenCalled();

    const dismissed = await dismissOnboardingForUser({
      userClient: userClient(),
      secure: true,
      setCookie,
    });
    expect(dismissed).toEqual({ ok: true });
    expect(setCookie).toHaveBeenCalledWith(ONBOARDING_DISMISSED_COOKIE, "1", {
      httpOnly: true,
      path: "/",
      sameSite: "lax",
      secure: true,
    });
    const options = setCookie.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(options).not.toHaveProperty("domain");
    expect(options).not.toHaveProperty("maxAge");
    expect(options).not.toHaveProperty("expires");
  });
});
