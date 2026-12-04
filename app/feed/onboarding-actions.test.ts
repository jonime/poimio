import { beforeEach, describe, expect, it, vi } from "vitest";
import { dismissOnboarding, saveOnboardingTopics } from "./onboarding-actions.ts";

const {
  saveOnboardingTopicsForUser,
  dismissOnboardingForUser,
  createClient,
  createServiceRoleClient,
  revalidatePath,
  cookies,
  refresh,
  userClient,
  serviceClient,
  cookieStore,
} = vi.hoisted(() => ({
  saveOnboardingTopicsForUser: vi.fn(),
  dismissOnboardingForUser: vi.fn(),
  createClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  revalidatePath: vi.fn(),
  cookies: vi.fn(),
  refresh: vi.fn(),
  userClient: { kind: "user" },
  serviceClient: { kind: "service" },
  cookieStore: { set: vi.fn() },
}));

vi.mock("../../lib/onboarding.ts", () => ({
  saveOnboardingTopicsForUser,
  dismissOnboardingForUser,
}));
vi.mock("../../lib/supabase/server.ts", () => ({ createClient }));
vi.mock("../../lib/supabase/service-role.ts", () => ({ createServiceRoleClient }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/headers", () => ({ cookies }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => {
  vi.clearAllMocks();
  createClient.mockResolvedValue(userClient);
  createServiceRoleClient.mockReturnValue(serviceClient);
  cookies.mockResolvedValue(cookieStore);
  saveOnboardingTopicsForUser.mockResolvedValue({ ok: true, saved: 1 });
  dismissOnboardingForUser.mockImplementation(
    async (input: { setCookie: (name: string, value: string, options: object) => void }) => {
      input.setCookie("poimio_onboarding_dismissed", "1", { httpOnly: true });
      return { ok: true };
    },
  );
});

describe("onboarding actions", () => {
  it("revalidates after a save and does not refresh the router", async () => {
    await expect(saveOnboardingTopics(["ai-software"])).resolves.toEqual({ ok: true, saved: 1 });
    const input = saveOnboardingTopicsForUser.mock.calls[0]?.[0] as {
      topicIds: unknown;
      userClient: unknown;
      createServiceClient: () => unknown;
    };
    expect(input.topicIds).toEqual(["ai-software"]);
    expect(input.userClient).toBe(userClient);
    expect(input.createServiceClient()).toBe(serviceClient);
    expect(revalidatePath).toHaveBeenCalledWith("/");
    expect(revalidatePath).toHaveBeenCalledWith("/preferences/tune");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("does not revalidate a failed save", async () => {
    saveOnboardingTopicsForUser.mockResolvedValueOnce({
      ok: false,
      error: "save_failed",
      message: "Could not save topics. Try again.",
    });
    await saveOnboardingTopics(["ai-software"]);
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("sets the dismissal cookie through the verified helper", async () => {
    await dismissOnboarding();
    expect(dismissOnboardingForUser).toHaveBeenCalledWith(
      expect.objectContaining({ userClient, secure: false }),
    );
    expect(cookieStore.set).toHaveBeenCalledWith(
      "poimio_onboarding_dismissed",
      "1",
      expect.objectContaining({ httpOnly: true }),
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});
