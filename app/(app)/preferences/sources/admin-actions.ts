"use server";

import { revalidatePath } from "next/cache";
import { describeExistingSource } from "@/lib/source-descriptions";
import { getSourceDiscoveryAdminUserId } from "@/lib/source-discovery-access";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

const validId = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export async function generateDescription(sourceId: unknown) {
  if (!(await getSourceDiscoveryAdminUserId(await createClient())))
    return { ok: false as const, error: "not_found" };
  if (!validId(sourceId)) return { ok: false as const, error: "invalid_request" };
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) return { ok: false as const, error: "unavailable" };
  try {
    await describeExistingSource(createServiceRoleClient(), sourceId, key);
    revalidatePath("/preferences/sources");
    return { ok: true as const };
  } catch (error) {
    const code = error instanceof Error ? error.message : "generation_failed";
    return {
      ok: false as const,
      error: code === "no_titles" || code === "changed" ? code : "generation_failed",
    };
  }
}

export async function setSourceActive(sourceId: unknown, active: unknown) {
  if (!(await getSourceDiscoveryAdminUserId(await createClient())))
    return { ok: false as const, error: "not_found" };
  if (!validId(sourceId) || typeof active !== "boolean")
    return { ok: false as const, error: "invalid_request" };
  try {
    let query = createServiceRoleClient()
      .from("sources")
      .update({ is_active: active, deactivated_at: active ? null : new Date().toISOString() })
      .eq("id", sourceId)
      .eq("is_active", !active);
    if (active) query = query.not("deactivated_at", "is", null);
    const result = await query.select("id").maybeSingle();
    if (result.error || !result.data) return { ok: false as const, error: "save_failed" };
    revalidatePath("/preferences/sources");
    revalidatePath("/");
    revalidatePath("/admin/sources");
    return { ok: true as const };
  } catch {
    return { ok: false as const, error: "save_failed" };
  }
}

export async function removeSource(sourceId: unknown) {
  if (!(await getSourceDiscoveryAdminUserId(await createClient())))
    return { ok: false as const, error: "not_found" };
  if (!validId(sourceId)) return { ok: false as const, error: "invalid_request" };
  try {
    const result = await createServiceRoleClient().rpc("remove_source", { p_source_id: sourceId });
    if (result.error || result.data !== true) return { ok: false as const, error: "remove_failed" };
    revalidatePath("/preferences/sources");
    revalidatePath("/admin/sources");
    revalidatePath("/");
    return { ok: true as const };
  } catch {
    return { ok: false as const, error: "remove_failed" };
  }
}
