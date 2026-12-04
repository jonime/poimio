import type { SupabaseClient, User } from "@supabase/supabase-js";

export const ACCOUNT_EXPORT_PAGE_SIZE = 1_000;
export const ACCOUNT_EXPORT_MAX_BYTES = 4 * 1024 * 1024;
export const ACCOUNT_EXPORT_TIMEOUT_MS = 20_000;

type Cursor = string | number;

export class AccountExportQueryError extends Error {}
export class AccountExportLimitError extends Error {}

interface ExportOptions {
  deadlineAt?: number;
  abortSignal?: AbortSignal;
}

interface FeedbackRow {
  item_id: string;
  kind: string;
  via: string;
  created_at: string;
  updated_at: string;
  content_items: {
    title: string;
    url: string;
    sources: { name: string } | null;
  } | null;
}

interface PreferenceRow {
  id: string;
  label: string;
  direction: string;
  description_fi: string;
  description_en: string;
  created_at: string;
  updated_at: string;
}

interface HiddenSourceRow {
  source_id: string;
  created_at: string;
  sources: { name: string } | null;
}

interface ItemClickRow {
  item_id: string;
  clicked_at: string;
  content_items: { title: string; url: string } | null;
}

interface FeedbackEventRow {
  id: number;
  item_id: string;
  action: string;
  kind: string;
  via: string | null;
  created_at: string;
}

interface ServedRow {
  id: number;
  page_id: string;
  item_id: string;
  card_position: number;
  representative_id: string;
  reason: string;
  served_at: string;
}

interface LlmUsageRow {
  id: string;
  kind: string;
  created_at: string;
}

export const exportedUserTableKeys = [
  "feedback",
  "feed_preferences",
  "hidden_sources",
  "item_clicks",
  "feedback_events",
  "feed_served",
  "llm_usage",
  "admins",
] as const;

export async function readKeysetPages<Row>(
  fetchPage: (cursor: Cursor | null) => Promise<Row[]>,
  cursorFor: (row: Row) => Cursor,
): Promise<Row[]> {
  const rows: Row[] = [];
  let cursor: Cursor | null = null;
  let complete = false;

  while (!complete) {
    const page = await fetchPage(cursor);
    rows.push(...page);
    complete = page.length < ACCOUNT_EXPORT_PAGE_SIZE;
    if (complete) continue;
    const last = page.at(-1);
    if (!last) throw new AccountExportQueryError("Export page has no cursor row.");
    const next = cursorFor(last);
    if (next === cursor) throw new AccountExportQueryError("Export pagination made no progress.");
    cursor = next;
  }
  return rows;
}

async function beforeDeadline<T>(
  work: PromiseLike<T>,
  deadlineAt: number,
  abortController?: AbortController,
): Promise<T> {
  const remaining = deadlineAt - performance.now();
  if (remaining <= 0) {
    abortController?.abort();
    throw new AccountExportLimitError("Account export timed out.");
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      abortController?.abort();
      reject(new AccountExportLimitError("Account export timed out."));
    }, remaining);
  });
  try {
    return await Promise.race([Promise.resolve(work), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function accountExportSize(serialized: string): number {
  return new TextEncoder().encode(serialized).byteLength;
}

export async function buildAccountExport(
  supabase: SupabaseClient,
  user: User,
  options: ExportOptions = {},
) {
  const deadlineAt = options.deadlineAt ?? performance.now() + ACCOUNT_EXPORT_TIMEOUT_MS;
  const abortController = options.abortSignal ? undefined : new AbortController();
  const abortSignal = options.abortSignal ?? abortController?.signal;

  const queryPage = async <Row>(
    table: string,
    select: string,
    key: string,
    cursor: Cursor | null,
  ): Promise<Row[]> => {
    let query = supabase
      .from(table)
      .select(select)
      .order(key, { ascending: true })
      .limit(ACCOUNT_EXPORT_PAGE_SIZE);
    if (cursor !== null) query = query.gt(key, cursor);
    if (abortSignal) query = query.abortSignal(abortSignal);
    const result = await beforeDeadline(query, deadlineAt, abortController);
    if (result.error) {
      if (abortSignal?.aborted) throw new AccountExportLimitError("Account export timed out.");
      throw new AccountExportQueryError(`Could not read ${table}.`);
    }
    return (result.data ?? []) as Row[];
  };

  const feedback = readKeysetPages(
    (cursor) =>
      queryPage<FeedbackRow>(
        "feedback",
        "item_id,kind,via,created_at,updated_at,content_items(title,url,sources(name))",
        "item_id",
        cursor,
      ),
    (row) => row.item_id,
  );
  const feedPreferences = readKeysetPages(
    (cursor) =>
      queryPage<PreferenceRow>(
        "feed_preferences",
        "id,label,direction,description_fi,description_en,created_at,updated_at",
        "id",
        cursor,
      ),
    (row) => (row as PreferenceRow & { id: string }).id,
  );
  const hiddenSources = readKeysetPages(
    (cursor) =>
      queryPage<HiddenSourceRow>(
        "hidden_sources",
        "source_id,created_at,sources(name)",
        "source_id",
        cursor,
      ),
    (row) => row.source_id,
  );
  const itemClicks = readKeysetPages(
    (cursor) =>
      queryPage<ItemClickRow>(
        "item_clicks",
        "item_id,clicked_at,content_items(title,url)",
        "item_id",
        cursor,
      ),
    (row) => row.item_id,
  );
  const feedbackEvents = readKeysetPages(
    (cursor) =>
      queryPage<FeedbackEventRow>(
        "feedback_events",
        "id,item_id,action,kind,via,created_at",
        "id",
        cursor,
      ),
    (row) => row.id,
  );
  const feedServed = readKeysetPages(
    (cursor) =>
      queryPage<ServedRow>(
        "feed_served",
        "id,page_id,item_id,card_position,representative_id,reason,served_at",
        "id",
        cursor,
      ),
    (row) => row.id,
  );
  const llmUsage = readKeysetPages(
    (cursor) => queryPage<LlmUsageRow>("llm_usage", "id,kind,created_at", "id", cursor),
    (row) => row.id,
  );

  let adminBuilder = supabase.from("admins").select("created_at");
  if (abortSignal) adminBuilder = adminBuilder.abortSignal(abortSignal);
  const adminPromise = beforeDeadline(adminBuilder.maybeSingle(), deadlineAt, abortController);

  let results: [
    FeedbackRow[],
    PreferenceRow[],
    HiddenSourceRow[],
    ItemClickRow[],
    FeedbackEventRow[],
    ServedRow[],
    LlmUsageRow[],
    Awaited<typeof adminPromise>,
  ];
  try {
    results = await Promise.all([
      feedback,
      feedPreferences,
      hiddenSources,
      itemClicks,
      feedbackEvents,
      feedServed,
      llmUsage,
      adminPromise,
    ]);
  } catch (error) {
    abortController?.abort();
    throw error;
  }
  const [
    feedbackRows,
    preferenceRows,
    hiddenSourceRows,
    clickRows,
    eventRows,
    servedRows,
    usageRows,
    adminResult,
  ] = results;
  if (adminResult.error) {
    if (abortSignal?.aborted) throw new AccountExportLimitError("Account export timed out.");
    throw new AccountExportQueryError("Could not read admins.");
  }

  const exportedAt = new Date().toISOString();
  return {
    exported_at: exportedAt,
    format_version: 1,
    note: "This file covers personal data stored in the service. Authentication audit logs, provider logs, backups, and other personal data can be requested by email.",
    account: {
      id: user.id,
      email: user.email ?? null,
      created_at: user.created_at,
      last_sign_in_at: user.last_sign_in_at ?? null,
      user_metadata: {
        full_name:
          typeof user.user_metadata.full_name === "string" ? user.user_metadata.full_name : null,
        avatar_url:
          typeof user.user_metadata.avatar_url === "string" ? user.user_metadata.avatar_url : null,
      },
      identities: (user.identities ?? []).map((identity) => ({
        provider: identity.provider,
        identity_id: identity.identity_id,
        created_at: identity.created_at,
        last_sign_in_at: identity.last_sign_in_at ?? null,
      })),
    },
    feedback: feedbackRows.map((row) => ({
      item_id: row.item_id,
      kind: row.kind,
      via: row.via,
      created_at: row.created_at,
      updated_at: row.updated_at,
      item_title: row.content_items?.title ?? null,
      item_url: row.content_items?.url ?? null,
      source_name: row.content_items?.sources?.name ?? null,
    })),
    feed_preferences: preferenceRows.map(({ id: _id, ...row }) => row),
    hidden_sources: hiddenSourceRows.map((row) => ({
      source_id: row.source_id,
      source_name: row.sources?.name ?? null,
      hidden_at: row.created_at,
    })),
    item_clicks: clickRows.map((row) => ({
      item_id: row.item_id,
      title: row.content_items?.title ?? null,
      url: row.content_items?.url ?? null,
      opened_at: row.clicked_at,
    })),
    feedback_events: eventRows,
    feed_served: servedRows,
    llm_usage: usageRows.map((row) => ({ kind: row.kind, created_at: row.created_at })),
    admins: {
      is_admin: adminResult.data != null,
      created_at:
        adminResult.data != null && "created_at" in adminResult.data
          ? (adminResult.data.created_at as string)
          : null,
    },
  };
}
