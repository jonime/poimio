"use server";

import { revalidatePath } from "next/cache";
import { getSourceDiscoveryAdminUserId } from "@/lib/source-discovery-access";
import { type CatalogScanResult, scanInactiveCatalog } from "@/lib/source-discovery-scan";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export type CatalogScanActionResult =
  | { ok: true; result: CatalogScanResult }
  | { ok: false; error: "not_found" | "scan_failed" };

export type CandidateDecisionStatus =
  | "approved"
  | "rejected"
  | "unchanged"
  | "already_decided"
  | "already_known"
  | "stale"
  | "not_found";

export type CandidateDecisionActionResult =
  | { ok: true; status: CandidateDecisionStatus }
  | { ok: false; error: "not_found" | "invalid_request" | "decision_failed" };

export async function scanCatalog(): Promise<CatalogScanActionResult> {
  const userClient = await createClient();
  const adminUserId = await getSourceDiscoveryAdminUserId(userClient);
  if (!adminUserId) return { ok: false, error: "not_found" };

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("source_discovery_scan_failed: missing OPENAI_API_KEY");
    return { ok: false, error: "scan_failed" };
  }

  try {
    const result = await scanInactiveCatalog(createServiceRoleClient(), apiKey, adminUserId);
    revalidatePath("/admin/sources");
    return { ok: true, result };
  } catch (error) {
    console.error("source_discovery_scan_failed", error);
    return { ok: false, error: "scan_failed" };
  }
}

export async function decideCandidate(
  candidateId: unknown,
  decision: unknown,
): Promise<CandidateDecisionActionResult> {
  if (
    typeof candidateId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      candidateId,
    ) ||
    (decision !== "approve" && decision !== "reject")
  ) {
    return { ok: false, error: "invalid_request" };
  }

  const userClient = await createClient();
  const adminUserId = await getSourceDiscoveryAdminUserId(userClient);
  if (!adminUserId) return { ok: false, error: "not_found" };

  const { data, error } = await createServiceRoleClient().rpc("decide_source_candidate", {
    p_candidate_id: candidateId,
    p_decision: decision,
  });
  if (error) {
    console.error("source_discovery_decision_failed", error);
    return { ok: false, error: "decision_failed" };
  }

  if (
    data !== "approved" &&
    data !== "rejected" &&
    data !== "unchanged" &&
    data !== "already_decided" &&
    data !== "already_known" &&
    data !== "stale" &&
    data !== "not_found"
  ) {
    console.error("source_discovery_decision_failed: unexpected database result");
    return { ok: false, error: "decision_failed" };
  }

  revalidatePath("/admin/sources");
  if (data === "approved") {
    revalidatePath("/");
    revalidatePath("/preferences/sources");
  }
  return { ok: true, status: data };
}

export type ManualPreviewResult =
  | { ok: true; source: import("@/lib/manual-source-discovery").ManualSource }
  | { ok: false; error: "not_found" | "invalid_url" | "discovery_failed" | "already_known" };

export async function previewManualSource(input: unknown): Promise<ManualPreviewResult> {
  const userClient = await createClient();
  if (!(await getSourceDiscoveryAdminUserId(userClient))) return { ok: false, error: "not_found" };
  if (typeof input !== "string" || input.length > 2048) return { ok: false, error: "invalid_url" };
  try {
    const { discoverManualSource } = await import("@/lib/manual-source-discovery");
    const source = await discoverManualSource(input);
    const service = createServiceRoleClient();
    const [existing, candidate] = await Promise.all([
      service.from("sources").select("id").eq("feed_url", source.feedUrl).limit(1),
      service.from("source_candidates").select("id").eq("feed_url", source.feedUrl).limit(1),
    ]);
    if (existing.error || candidate.error) return { ok: false, error: "discovery_failed" };
    if (existing.data.length || candidate.data.length) return { ok: false, error: "already_known" };
    return { ok: true, source };
  } catch {
    return { ok: false, error: "discovery_failed" };
  }
}

export async function submitManualSource(
  input: unknown,
  name: unknown,
  language: unknown,
  expectedFeedUrl: unknown,
) {
  const userClient = await createClient();
  if (!(await getSourceDiscoveryAdminUserId(userClient)))
    return { ok: false as const, error: "not_found" };
  if (
    typeof input !== "string" ||
    input.length > 2048 ||
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 80 ||
    (language !== "fi" && language !== "en")
  ) {
    return { ok: false as const, error: "invalid_request" };
  }
  try {
    const { discoverManualSource } = await import("@/lib/manual-source-discovery");
    const source = await discoverManualSource(input);
    if (source.feedUrl !== expectedFeedUrl)
      return { ok: false as const, error: "discovery_failed" };
    const service = createServiceRoleClient();
    const existing = await service
      .from("sources")
      .select("id")
      .eq("feed_url", source.feedUrl)
      .limit(1);
    if (existing.error) return { ok: false as const, error: "save_failed" };
    if (existing.data.length) return { ok: false as const, error: "already_known" };
    const { data: candidate, error } = await service
      .from("source_candidates")
      .insert({
        origin: "manual",
        name: name.trim(),
        feed_url: source.feedUrl,
        site_url: source.siteUrl,
        kind: source.kind,
        language,
        sample_titles: source.sampleTitles,
        scanned_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (error)
      return {
        ok: false as const,
        error: error.code === "23505" ? "already_known" : "save_failed",
      };
    revalidatePath("/admin/sources");
    return { ok: true as const, candidateId: candidate.id };
  } catch {
    return { ok: false as const, error: "discovery_failed" };
  }
}
