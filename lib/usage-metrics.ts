import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export const metricSections = {
  activity: [
    "feed_pages",
    "cards_served",
    "clears",
    "first_opens",
    "hidden_sources",
    "preference_calls",
  ],
  sets_by_kind: ["like", "not_interested", "seen"],
  sets_by_via: ["button", "swipe"],
  quick_clear_by_kind: ["like", "not_interested", "seen"],
  quick_clear_by_via: ["button", "swipe"],
  position_liked: ["1-5", "6-10", "11-20", "21-30", "31+"],
  position_disliked: ["1-5", "6-10", "11-20", "21-30", "31+"],
  position_opened: ["1-5", "6-10", "11-20", "21-30", "31+"],
  reason_liked: ["similar", "preference", "opened", "recent", "exploring"],
  reason_disliked: ["similar", "preference", "opened", "recent", "exploring"],
  reason_opened: ["similar", "preference", "opened", "recent", "exploring"],
} as const;

export type MetricCell =
  | { suppressed: true; value: null }
  | { suppressed: false; value: number | null; denominator?: number; low_n?: boolean };

export type MetricsReport = {
  generated_at: string;
  window_days: 30;
  attribution_hours: 24;
  basis: "all_users" | "own";
  user_count_bucket: "3–4" | "5–9" | "10+" | null;
  sections: Record<keyof typeof metricSections, Record<string, MetricCell>>;
};

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid usage metrics");
  return value as Record<string, unknown>;
}

function sanitize(data: unknown, basis: MetricsReport["basis"]): MetricsReport {
  const result = object(data);
  if (result.suppressed !== false) throw new Error("Usage metrics unavailable");
  const inputSections = object(result.sections);
  const sections = {} as MetricsReport["sections"];
  for (const [section, cells] of Object.entries(metricSections)) {
    const inputCells = object(inputSections[section]);
    const rate =
      section.startsWith("quick_clear_") ||
      section.startsWith("position_") ||
      section.startsWith("reason_");
    const output: Record<string, MetricCell> = {};
    for (const name of cells) {
      const cell = object(inputCells[name]);
      if (cell.suppressed === true && cell.value === null) {
        output[name] = { suppressed: true, value: null };
      } else if (
        cell.suppressed === false &&
        (typeof cell.value === "number" || (rate && cell.value === null))
      ) {
        if (rate) {
          if (typeof cell.denominator !== "number" || typeof cell.low_n !== "boolean")
            throw new Error("Invalid usage rate");
          output[name] = {
            suppressed: false,
            value: cell.value,
            denominator: cell.denominator,
            low_n: cell.low_n,
          };
        } else {
          output[name] = { suppressed: false, value: cell.value };
        }
      } else throw new Error("Invalid usage cell");
    }
    sections[section as keyof typeof metricSections] = output;
  }
  const bucket = result.user_count_bucket;
  if (basis === "all_users" && bucket !== "3–4" && bucket !== "5–9" && bucket !== "10+")
    throw new Error("Invalid usage bucket");
  return {
    generated_at: new Date().toISOString(),
    window_days: 30,
    attribution_hours: 24,
    basis,
    user_count_bucket: basis === "own" ? null : (bucket as MetricsReport["user_count_bucket"]),
    sections,
  };
}

/** Call only after the request has verified administrator access. */
export async function getUsageMetrics(client: SupabaseClient): Promise<MetricsReport> {
  const crossUser = await createServiceRoleClient().rpc("usage_metrics");
  if (crossUser.error) throw crossUser.error;
  if (object(crossUser.data).suppressed === true) {
    const own = await client.rpc("usage_metrics");
    if (own.error) throw own.error;
    return sanitize(own.data, "own");
  }
  return sanitize(crossUser.data, "all_users");
}
