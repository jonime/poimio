import { createHash } from "node:crypto";
import { onboardingCatalog } from "./onboarding-catalog.ts";

export const ONBOARDING_DISMISSED_COOKIE = "poimio_onboarding_dismissed";
export const ONBOARDING_PREFERENCE_NAMESPACE = "9c1e5b70-2a4d-4f8b-9e16-7d3a0c5b8f21";
export const MAX_ONBOARDING_PICKS = 5;
export const PREFERENCE_CAP_MESSAGE = "A user can have at most 20 active preferences";

const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export interface OnboardingChoice {
  id: string;
  label: string;
}

export type OnboardingSaveError =
  | "unauthenticated"
  | "invalid_input"
  | "flipped"
  | "limit_reached"
  | "save_failed";

export type OnboardingSaveResult =
  | { ok: true; saved: number }
  | { ok: false; error: OnboardingSaveError; message: string };

export interface OnboardingCookieOptions {
  httpOnly: true;
  path: "/";
  sameSite: "lax";
  secure: boolean;
}

interface ClaimsClient {
  auth: {
    getClaims: () => Promise<{
      data: { claims?: { sub?: string } } | null;
      error: { message: string } | null;
    }>;
  };
}

interface PreferenceRead {
  id: string;
  direction: string;
}

interface QueryError {
  code?: string;
  message: string;
}

export interface PreferenceInsert {
  id: string;
  user_id: string;
  label: string;
  direction: "more";
  description_fi: string;
  description_en: string;
  embedding_fi: string;
  embedding_en: string;
  embedding_model: string;
}

interface InsertQuery {
  upsert: (
    rows: readonly PreferenceInsert[],
    options: { onConflict: "id"; ignoreDuplicates: true },
  ) => Promise<{ error: QueryError | null }>;
}

interface ReadQuery {
  select: (columns: string) => {
    in: (
      column: string,
      values: readonly string[],
    ) => Promise<{
      data: PreferenceRead[] | null;
      error: QueryError | null;
    }>;
  };
}

export interface OnboardingServiceClient {
  from: (table: "feed_preferences") => InsertQuery;
}

export interface OnboardingUserClient extends ClaimsClient {
  from: (table: "feed_preferences") => ReadQuery;
}

function vectorLiteral(vector: readonly number[]): string {
  return `[${vector.join(",")}]`;
}

function uuidBytes(uuid: string): Buffer {
  return Buffer.from(uuid.replaceAll("-", ""), "hex");
}

export function onboardingPreferenceId(userId: string, topicId: string): string {
  const hash = createHash("sha1")
    .update(uuidBytes(ONBOARDING_PREFERENCE_NAMESPACE))
    .update(`${userId}:${topicId}`)
    .digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  const version = bytes[6];
  const variant = bytes[8];
  if (version === undefined || variant === undefined) throw new Error("invalid uuid bytes");
  bytes[6] = (version & 0x0f) | 0x50;
  bytes[8] = (variant & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function nextOnboardingSelection(
  current: readonly string[],
  next: readonly string[],
): string[] {
  if (next.length > MAX_ONBOARDING_PICKS) return [...current];
  return [...next];
}

export function onboardingDismissalCookie(secure: boolean): {
  name: string;
  value: string;
  options: OnboardingCookieOptions;
} {
  return {
    name: ONBOARDING_DISMISSED_COOKIE,
    value: "1",
    options: { httpOnly: true, path: "/", sameSite: "lax", secure },
  };
}

async function userIdFrom(client: ClaimsClient): Promise<string | null> {
  const { data, error } = await client.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || typeof userId !== "string" || !uuidPattern.test(userId)) return null;
  return userId;
}

function selectedTopicIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_ONBOARDING_PICKS) {
    return null;
  }
  if (value.some((entry) => typeof entry !== "string")) return null;
  const ids = value as string[];
  const known = new Set(onboardingCatalog().topics.map((topic) => topic.id));
  if (new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) return null;
  return ids;
}

function isPreferenceCap(error: QueryError | null): boolean {
  return error?.code === "23514" && error.message.includes(PREFERENCE_CAP_MESSAGE);
}

function failed(error: OnboardingSaveError, message: string): OnboardingSaveResult {
  return { ok: false, error, message };
}

async function readSelected(
  client: OnboardingUserClient,
  ids: readonly string[],
): Promise<PreferenceRead[] | null> {
  const read = await client.from("feed_preferences").select("id,direction").in("id", ids);
  if (read.error || read.data === null) return null;
  return read.data;
}

function resultFromRows(
  ids: readonly string[],
  rows: readonly PreferenceRead[],
): OnboardingSaveResult | null {
  const byId = new Map(rows.map((row) => [row.id, row.direction]));
  if (ids.every((id) => byId.get(id) === "more")) return { ok: true, saved: ids.length };
  if (ids.some((id) => byId.get(id) === "less")) {
    return failed("flipped", "Change that topic in Tune feed.");
  }
  return null;
}

export async function saveOnboardingTopicsForUser(input: {
  topicIds: unknown;
  userClient: OnboardingUserClient;
  createServiceClient: () => OnboardingServiceClient;
}): Promise<OnboardingSaveResult> {
  const userId = await userIdFrom(input.userClient);
  if (userId === null) return failed("unauthenticated", "Authentication required.");
  const topicIds = selectedTopicIds(input.topicIds);
  if (topicIds === null) return failed("invalid_input", "Choose 1 to 5 topics.");

  const topics = new Map(onboardingCatalog().topics.map((topic) => [topic.id, topic]));
  const rows = topicIds.map((topicId) => {
    const topic = topics.get(topicId);
    if (!topic) throw new Error(`missing onboarding topic ${topicId}`);
    return {
      id: onboardingPreferenceId(userId, topicId),
      user_id: userId,
      label: topic.label,
      direction: "more" as const,
      description_fi: topic.description_fi,
      description_en: topic.description_en,
      embedding_fi: vectorLiteral(topic.embedding_fi),
      embedding_en: vectorLiteral(topic.embedding_en),
      embedding_model: onboardingCatalog().embedding_model,
    };
  });
  const ids = rows.map((row) => row.id);
  const inserted = await input.createServiceClient().from("feed_preferences").upsert(rows, {
    onConflict: "id",
    ignoreDuplicates: true,
  });
  const existing = await readSelected(input.userClient, ids);
  if (existing === null) return failed("save_failed", "Could not save topics. Try again.");
  const present = resultFromRows(ids, existing);
  if (present) return present;
  if (isPreferenceCap(inserted.error)) {
    return failed("limit_reached", "You can have at most 20 preferences. Delete one to add more.");
  }
  return failed("save_failed", "Could not save topics. Try again.");
}

export async function dismissOnboardingForUser(input: {
  userClient: ClaimsClient;
  secure: boolean;
  setCookie: (name: string, value: string, options: OnboardingCookieOptions) => void;
}): Promise<{ ok: true } | { ok: false; error: "unauthenticated"; message: string }> {
  const userId = await userIdFrom(input.userClient);
  if (userId === null)
    return { ok: false, error: "unauthenticated", message: "Authentication required." };
  const cookie = onboardingDismissalCookie(input.secure);
  input.setCookie(cookie.name, cookie.value, cookie.options);
  return { ok: true };
}
