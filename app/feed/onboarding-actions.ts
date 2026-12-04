"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import {
  dismissOnboardingForUser,
  type OnboardingSaveResult,
  type OnboardingServiceClient,
  type OnboardingUserClient,
  saveOnboardingTopicsForUser,
} from "../../lib/onboarding.ts";
import { createClient } from "../../lib/supabase/server.ts";
import { createServiceRoleClient } from "../../lib/supabase/service-role.ts";

function userClient(client: Awaited<ReturnType<typeof createClient>>): OnboardingUserClient {
  return client as unknown as OnboardingUserClient;
}

export async function saveOnboardingTopics(topicIds: unknown): Promise<OnboardingSaveResult> {
  const result = await saveOnboardingTopicsForUser({
    topicIds,
    userClient: userClient(await createClient()),
    createServiceClient: () => createServiceRoleClient() as unknown as OnboardingServiceClient,
  });
  if (result.ok) {
    revalidatePath("/");
    revalidatePath("/preferences/tune");
  }
  return result;
}

export async function dismissOnboarding(): Promise<
  Awaited<ReturnType<typeof dismissOnboardingForUser>>
> {
  const cookieStore = await cookies();
  return dismissOnboardingForUser({
    userClient: await createClient(),
    secure: process.env.NODE_ENV === "production",
    setCookie: (name, value, options) => {
      cookieStore.set(name, value, options);
    },
  });
}
