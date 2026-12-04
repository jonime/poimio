"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

const DELETE_TIMEOUT_MS = 10_000;

export type DeleteAccountResult = {
  ok: false;
  error: "confirmation_required" | "not_signed_in" | "delete_failed" | "delete_unconfirmed";
};

async function deleteUserWithTimeout(
  service: ReturnType<typeof createServiceRoleClient>,
  userId: string,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deletion = service.auth.admin.deleteUser(userId).then(
    (result) => ({ kind: "result" as const, result }),
    () => ({ kind: "error" as const }),
  );
  const timeout = new Promise<{ kind: "timeout" }>((resolve) => {
    timer = setTimeout(() => resolve({ kind: "timeout" }), DELETE_TIMEOUT_MS);
  });
  const outcome = await Promise.race([deletion, timeout]);
  if (timer) clearTimeout(timer);
  return outcome;
}

function lookupStatus(result: {
  data: { user: unknown } | null;
  error: { status?: number | undefined; code?: string | undefined } | null;
}): "present" | "missing" | "failed" {
  if (result.error) {
    return result.error.status === 404 || result.error.code === "user_not_found"
      ? "missing"
      : "failed";
  }
  return result.data?.user == null ? "missing" : "present";
}

export async function deleteAccount(confirmation: unknown): Promise<DeleteAccountResult> {
  if (confirmation !== "DELETE") {
    return { ok: false, error: "confirmation_required" };
  }

  const supabase = await createClient();
  const { data, error: userError } = await supabase.auth.getUser();
  const userId = data.user?.id;
  if (userError || !userId) {
    return { ok: false, error: "not_signed_in" };
  }

  const service = createServiceRoleClient();
  const deletion = await deleteUserWithTimeout(service, userId);
  let committed = deletion.kind === "result" && deletion.result.error == null;

  if (!committed) {
    try {
      const existingUser = await service.auth.admin.getUserById(userId);
      const status = lookupStatus(existingUser);
      if (status === "failed") return { ok: false, error: "delete_unconfirmed" };
      if (status === "present") return { ok: false, error: "delete_failed" };
      committed = true;
    } catch {
      return { ok: false, error: "delete_unconfirmed" };
    }
  }

  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // The hard delete is already committed; local sign-out is best-effort cleanup.
  }
  redirect("/?account=deleted");
}
