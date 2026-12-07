/**
 * Database writes for the ingestion pipeline (spec 001, task 6).
 *
 * Ingestion is the only writer of the shared tables. It always runs with the
 * service-role key (server-side only; design §5.1), and the migration
 * 20261028000000 keeps every other role read-only (RLS enabled, `select`
 * granted to `authenticated`, nothing else).
 *
 * Two write paths, both idempotent so a re-run is always safe:
 *
 * - `insertItems` — inserts one source's parsed items with
 *   `insert … on conflict (url) do nothing`. The first source to deliver an
 *   item wins; only newly inserted rows are counted/returned, so "new items"
 *   per source is exact and a repeat run reports 0.
 * - `updateSource` — applies a status patch (`etag`, `last_modified`,
 *   `last_fetched_at`, `last_success_at`, `last_error`) built by
 *   {@link patchForOutcome}, so a failing source is recorded without
 *   stopping the run.
 *
 * The {@link IngestDb} interface is deliberately narrow so the pipeline can
 * be unit-tested with a fake; {@link createIngestDb} is the supabase-js
 * adapter used by the `pnpm ingest` command (task 8).
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cleanupExpiredTrials } from "./anonymous-trial-cleanup.ts";
import { SITE_WIDE_DESCRIPTIONS } from "./enrich/page.ts";
import type { ParsedItem } from "./normalize/parse.ts";
import { NASA_RELEASES_FEED_URL } from "./thumbnails/publisher.ts";

/** A row from the shared `sources` table (camelCase). */
export interface Source {
  id: string;
  name: string;
  feedUrl: string;
  siteUrl: string | null;
  kind: "rss" | "youtube";
  /** Set per source, not detected per item. */
  language: "fi" | "en";
  isActive: boolean;
  etag: string | null;
  lastModified: string | null;
  /** ISO timestamp string or null, as returned by PostgREST. */
  lastFetchedAt: string | null;
  lastSuccessAt: string | null;
  /** Human-readable last fetch/parse error, or null. */
  lastError: string | null;
  createdAt: string;
}

/**
 * Status fields an ingestion run may change on a `sources` row. Only the
 * keys present in the patch are written, so e.g. a fetch error never
 * clobbers the stored conditional-GET state.
 */
export interface SourceStatusPatch {
  etag?: string | null;
  lastModified?: string | null;
  lastFetchedAt?: Date | null;
  lastSuccessAt?: Date | null;
  lastError?: string | null;
}

/**
 * What happened with one source during an ingestion run.
 *
 * - `fetched` — HTTP 200 and parsed successfully. The stored
 *   etag/last-modified are updated when the server sends new values or
 *   cleared when a redirected feed is parsed successfully.
 * - `not_modified` — HTTP 304; the fetch is confirmed successful.
 * - `error` with phase `fetch` — network/HTTP failure. The conditional-GET
 *   state and `last_success_at` are kept, so the next run retries
 *   conditionally.
 * - `error` with phase `parse` — the body arrived but was rejected.
 *   The conditional-GET state is cleared so the next run re-fetches
 *   unconditionally; otherwise a persistently unparseable feed whose etag
 *   never changes would answer 304 forever and never be ingested.
 */
export type SourceOutcome =
  | {
      kind: "fetched";
      /** Number of newly inserted items from this fetch. */
      newItems: number;
      etag?: string | null;
      lastModified?: string | null;
    }
  | { kind: "not_modified" }
  | { kind: "error"; phase: "fetch" | "parse"; error: string };

/**
 * The database surface the ingestion pipeline needs.
 *
 * Kept narrow on purpose so it can be faked in unit tests; the supabase-js
 * implementation is {@link createIngestDb}.
 */
export interface IngestDb {
  /** All sources with `is_active = true`, ordered by name. */
  listActiveSources(): Promise<Source[]>;

  /** Eligible pending embeddings, ordered by creation time and ID. */
  listUnembeddedItems(limit: number, itemIds?: string[]): Promise<UnembeddedItem[]>;

  /** Save a vector only if this item is still unembedded. */
  saveEmbedding(id: string, embedding: number[], model: string): Promise<boolean>;

  /**
   * Insert one source's parsed items, deduplicated on the normalized
   * `url` (`insert … on conflict (url) do nothing`; the first source to
   * deliver a URL wins). Items without a usable http(s) URL are skipped.
   *
   * @returns the IDs and URLs of newly inserted rows (conflicts are skipped).
   */
  insertItems(
    source: Pick<Source, "id" | "language">,
    items: ParsedItem[],
  ): Promise<InsertedItem[]>;

  /** Apply a status patch to one `sources` row. */
  updateSource(id: string, patch: SourceStatusPatch): Promise<void>;
}

export interface InsertedItem {
  id: string;
  url: string;
}

export interface ThumbnailWriter {
  saveThumbnail(id: string, expected: string | null, thumbnail: string | null): Promise<boolean>;
}

export interface ThumbnailCursor {
  publishedAt: string;
  id: string;
}

export interface ThumbnailRow extends ThumbnailCursor {
  url: string;
  thumbnailUrl: string | null;
}

export interface ThumbnailBackfillDb extends ThumbnailWriter {
  listRecentThumbnailRows(
    since: Date,
    through: Date,
    limit: number,
    after?: ThumbnailCursor,
  ): Promise<ThumbnailRow[]>;
}

export type SummaryOrigin = "feed" | "page_metadata" | "ai_generated";

export interface EnrichmentItem {
  id: string;
  url: string;
  title: string;
  summary: string | null;
  language: "fi" | "en";
  attemptCount: number;
}

export interface EnrichmentDb {
  listDueEnrichmentItems(limit: number, now: Date, ids?: string[]): Promise<EnrichmentItem[]>;
  saveEnrichedSummary(
    id: string,
    expectedAttemptCount: number,
    summary: string,
    origin: Exclude<SummaryOrigin, "feed">,
    attemptedAt: Date,
  ): Promise<boolean>;
  saveEnrichmentFailure(
    id: string,
    expectedAttemptCount: number,
    attemptedAt: Date,
    nextAttemptAt: Date | null,
    error: string,
    exhausted: boolean,
  ): Promise<boolean>;
}

export interface BackfillDb extends EnrichmentDb {
  listExhaustedEnrichmentItems(limit: number): Promise<EnrichmentItem[]>;
  requeueExhaustedEnrichmentItems(ids: string[]): Promise<number>;
  listSiteWideDescriptionItems(limit: number): Promise<EnrichmentItem[]>;
  requeueSiteWideDescriptionItems(ids: string[]): Promise<number>;
}

/** Content fields needed to create an embedding. */
export interface UnembeddedItem {
  id: string;
  title: string;
  summary: string | null;
  summaryOrigin: SummaryOrigin | null;
}

/* ------------------------------------------------------------------ *
 * Pure builders (unit-tested directly)
 * ------------------------------------------------------------------ */

/** The row shape written to `content_items` (snake_case for PostgREST). */
export interface ContentItemRow {
  source_id: string;
  type: "article" | "video";
  url: string;
  title: string;
  /** null when the item has no summary (e.g. Hacker News). */
  summary: string | null;
  summary_origin: "feed" | null;
  enrichment_status: "pending" | "completed";
  language: "fi" | "en";
  categories: string[];
  thumbnail_url: string | null;
  published_at: Date;
}

export function hasUsableUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Map normalized items to `content_items` rows.
 *
 * `language` is copied from the source (design §6.2); usable feed summaries
 * are marked complete, while missing summaries remain pending. Items without
 * a usable http(s) URL are skipped because a URL is the deduplication key.
 */
export function toContentItemRows(
  source: Pick<Source, "id" | "language">,
  items: ParsedItem[],
): ContentItemRow[] {
  return items
    .filter((item) => hasUsableUrl(item.url))
    .map((item) => {
      const summary = item.summary.trim() || null;
      return {
        source_id: source.id,
        type: item.type,
        url: item.url,
        title: item.title,
        summary,
        summary_origin: summary === null ? null : "feed",
        enrichment_status: summary === null ? "pending" : "completed",
        language: source.language,
        categories: item.categories,
        thumbnail_url: item.thumbnailUrl,
        published_at: item.publishedAt,
      };
    });
}

/**
 * Build the `sources` status patch for one source's outcome (see
 * {@link SourceOutcome} for the per-outcome semantics).
 */
export function patchForOutcome(outcome: SourceOutcome, now: Date = new Date()): SourceStatusPatch {
  switch (outcome.kind) {
    case "fetched": {
      const patch: SourceStatusPatch = {
        lastFetchedAt: now,
        lastSuccessAt: now,
        lastError: null,
      };
      // Replace the stored conditional-GET state only when the server sent
      // new values; keep whatever worked before otherwise.
      if (outcome.etag !== undefined) patch.etag = outcome.etag;
      if (outcome.lastModified !== undefined) {
        patch.lastModified = outcome.lastModified;
      }
      return patch;
    }
    case "not_modified":
      return { lastFetchedAt: now, lastSuccessAt: now, lastError: null };
    case "error":
      return {
        lastFetchedAt: now,
        lastError: outcome.error,
        ...(outcome.phase === "parse" ? { etag: null, lastModified: null } : {}),
      };
  }
}

/** Record one source's outcome with a single `updateSource` call. */
export async function recordSourceOutcome(
  db: IngestDb,
  sourceId: string,
  outcome: SourceOutcome,
  now: Date = new Date(),
): Promise<void> {
  await db.updateSource(sourceId, patchForOutcome(outcome, now));
}

/* ------------------------------------------------------------------ *
 * supabase-js adapter (service role)
 * ------------------------------------------------------------------ */

const SOURCE_COLUMNS =
  "id,name,feed_url,site_url,kind,language,is_active,etag,last_modified,last_fetched_at,last_success_at,last_error,created_at";

/** A `sources` row exactly as returned by PostgREST (snake_case). */
interface RawSourceRow {
  id: string;
  name: string;
  feed_url: string;
  site_url: string | null;
  kind: string;
  language: string;
  is_active: boolean;
  etag: string | null;
  last_modified: string | null;
  last_fetched_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  created_at: string;
}

function toSource(row: RawSourceRow): Source {
  return {
    id: row.id,
    name: row.name,
    feedUrl: row.feed_url,
    siteUrl: row.site_url,
    // The check constraints guarantee these values; normalize defensively.
    kind: row.kind === "youtube" ? "youtube" : "rss",
    language: row.language === "en" ? "en" : "fi",
    isActive: row.is_active,
    etag: row.etag,
    lastModified: row.last_modified,
    lastFetchedAt: row.last_fetched_at,
    lastSuccessAt: row.last_success_at,
    lastError: row.last_error,
    createdAt: row.created_at,
  };
}

/** Map a camelCase status patch to the snake_case keys PostgREST expects. */
function toSnakePatch(patch: SourceStatusPatch): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (patch.etag !== undefined) payload.etag = patch.etag;
  if (patch.lastModified !== undefined) {
    payload.last_modified = patch.lastModified;
  }
  if (patch.lastFetchedAt !== undefined) {
    payload.last_fetched_at = patch.lastFetchedAt;
  }
  if (patch.lastSuccessAt !== undefined) {
    payload.last_success_at = patch.lastSuccessAt;
  }
  if (patch.lastError !== undefined) payload.last_error = patch.lastError;
  return payload;
}

/**
 * Environment variables {@link createIngestDb} reads. The index signature
 * lets callers pass `process.env` (or a partial object in tests).
 */
export interface IngestDbEnv {
  /** Public project URL (safe to expose, hence the NEXT_PUBLIC_ name). */
  NEXT_PUBLIC_SUPABASE_URL?: string;
  /** Service-role key — server-side only, never a NEXT_PUBLIC_ variable. */
  SUPABASE_SERVICE_ROLE_KEY?: string;
  [key: string]: string | undefined;
}

interface ScheduledIngestionLease {
  claimScheduledIngestion(leaseId: string): Promise<boolean>;
  releaseScheduledIngestion(leaseId: string): Promise<void>;
  pruneUsageLogs(): Promise<void>;
  cleanupExpiredTrials(): Promise<void>;
}

/**
 * Create the ingestion database adapter from environment variables.
 *
 * Reads `NEXT_PUBLIC_SUPABASE_URL` (public project URL) and
 * `SUPABASE_SERVICE_ROLE_KEY` (server-side only — never a `NEXT_PUBLIC_`
 * variable). Throws immediately if either is missing, so a misconfigured
 * run fails before fetching any feeds.
 */
export function createIngestDb(
  env: IngestDbEnv = process.env,
): IngestDb & BackfillDb & ScheduledIngestionLease & ThumbnailBackfillDb {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;

  const missing = [
    ...(url ? [] : ["NEXT_PUBLIC_SUPABASE_URL"]),
    ...(serviceRoleKey ? [] : ["SUPABASE_SERVICE_ROLE_KEY"]),
  ];
  if (missing.length > 0) {
    throw new Error(`missing environment variables: ${missing.join(", ")} (see .env.example)`);
  }

  const client: SupabaseClient = createClient(url as string, serviceRoleKey as string);

  return {
    async pruneUsageLogs() {
      const { error } = await client.rpc("prune_usage_logs");
      if (error) throw new Error(`Pruning usage logs failed: ${error.message}`);
    },

    async cleanupExpiredTrials() {
      await cleanupExpiredTrials(client);
    },

    async claimScheduledIngestion(leaseId) {
      const { data, error } = await client.rpc("claim_scheduled_ingestion", { lease_id: leaseId });
      if (error) throw new Error(`Claiming the ingestion lease failed: ${error.message}`);
      return data === true;
    },

    async releaseScheduledIngestion(leaseId) {
      const { error } = await client
        .from("scheduled_ingestion_lease")
        .update({ lease_id: null, expires_at: "-infinity" })
        .eq("lease_id", leaseId);
      if (error) throw new Error(`Releasing the ingestion lease failed: ${error.message}`);
    },

    async listActiveSources() {
      const { data, error } = await client
        .from("sources")
        .select(SOURCE_COLUMNS)
        .eq("is_active", true)
        .order("name");
      if (error) {
        throw new Error(`loading active sources failed: ${error.message}`);
      }
      return (data as RawSourceRow[]).map(toSource);
    },

    async listUnembeddedItems(limit, itemIds) {
      if (limit === 0 || itemIds?.length === 0) return [];
      let query = client
        .from("content_items")
        .select("id,title,summary,summary_origin")
        .is("embedding", null)
        .eq("enrichment_status", "completed")
        .not("summary", "is", null)
        .order("created_at")
        .order("id");
      if (itemIds !== undefined) query = query.in("id", itemIds);
      const { data, error } = await query.limit(limit);
      if (error) {
        throw new Error(`loading unembedded content items failed: ${error.message}`);
      }
      return (
        data as Array<{
          id: string;
          title: string;
          summary: string | null;
          summary_origin: SummaryOrigin;
        }>
      ).map((row) => ({
        id: row.id,
        title: row.title,
        summary: row.summary,
        summaryOrigin: row.summary_origin,
      }));
    },

    async listDueEnrichmentItems(limit, now, ids) {
      if (ids?.length === 0) return [];
      let query = client
        .from("content_items")
        .select("id,url,title,summary,language,enrichment_attempt_count")
        .eq("enrichment_status", "pending")
        .or(
          `enrichment_next_attempt_at.is.null,enrichment_next_attempt_at.lte.${now.toISOString()}`,
        )
        .order("created_at");
      if (ids !== undefined) query = query.in("id", ids);
      const { data, error } = await query.limit(Math.max(0, limit));
      if (error) {
        throw new Error("loading due description enrichments failed");
      }
      return (
        data as Array<{
          id: string;
          url: string;
          title: string;
          summary: string | null;
          language: "fi" | "en";
          enrichment_attempt_count: number;
        }>
      ).map((row) => ({
        id: row.id,
        url: row.url,
        title: row.title,
        summary: row.summary,
        language: row.language,
        attemptCount: row.enrichment_attempt_count,
      }));
    },

    async listExhaustedEnrichmentItems(limit) {
      const { data, error } = await client
        .from("content_items")
        .select("id,url,title,summary,language,enrichment_attempt_count")
        .eq("enrichment_status", "exhausted")
        .order("created_at")
        .limit(Math.max(0, limit));
      if (error) {
        throw new Error("loading exhausted description enrichments failed");
      }
      return (
        data as Array<{
          id: string;
          url: string;
          title: string;
          summary: string | null;
          language: "fi" | "en";
          enrichment_attempt_count: number;
        }>
      ).map((row) => ({
        id: row.id,
        url: row.url,
        title: row.title,
        summary: row.summary,
        language: row.language,
        attemptCount: row.enrichment_attempt_count,
      }));
    },

    async listSiteWideDescriptionItems(limit) {
      const { data, error } = await client
        .from("content_items")
        .select("id,url,title,summary,language,enrichment_attempt_count")
        .eq("enrichment_status", "completed")
        .eq("summary_origin", "page_metadata")
        .in("summary", SITE_WIDE_DESCRIPTIONS)
        .order("created_at")
        .limit(Math.max(0, limit));
      if (error) {
        throw new Error("loading site-wide descriptions for requeue failed");
      }
      return (
        data as Array<{
          id: string;
          url: string;
          title: string;
          summary: string | null;
          language: "fi" | "en";
          enrichment_attempt_count: number;
        }>
      ).map((row) => ({
        id: row.id,
        url: row.url,
        title: row.title,
        summary: row.summary,
        language: row.language,
        attemptCount: row.enrichment_attempt_count,
      }));
    },

    async requeueSiteWideDescriptionItems(ids) {
      if (ids.length === 0) return 0;
      const { data, error } = await client
        .from("content_items")
        .update({
          summary: null,
          summary_origin: null,
          embedding: null,
          embedding_model: null,
          enrichment_status: "pending",
          enrichment_attempt_count: 0,
          enrichment_last_attempt_at: null,
          enrichment_next_attempt_at: null,
          enrichment_error: null,
        })
        .eq("enrichment_status", "completed")
        .eq("summary_origin", "page_metadata")
        .in("summary", SITE_WIDE_DESCRIPTIONS)
        .in("id", ids)
        .select("id");
      if (error) throw new Error("requeuing site-wide descriptions failed");
      return data?.length ?? 0;
    },

    async requeueExhaustedEnrichmentItems(ids) {
      if (ids.length === 0) return 0;
      const { data, error } = await client
        .from("content_items")
        .update({
          enrichment_status: "pending",
          enrichment_attempt_count: 0,
          enrichment_last_attempt_at: null,
          enrichment_next_attempt_at: null,
          enrichment_error: null,
        })
        .eq("enrichment_status", "exhausted")
        .in("id", ids)
        .select("id");
      if (error) throw new Error("requeuing exhausted descriptions failed");
      return data?.length ?? 0;
    },

    async saveEnrichedSummary(id, expectedAttemptCount, summary, origin, attemptedAt) {
      const { data, error } = await client
        .from("content_items")
        .update({
          summary,
          summary_origin: origin,
          enrichment_status: "completed",
          enrichment_attempt_count: expectedAttemptCount + 1,
          enrichment_last_attempt_at: attemptedAt.toISOString(),
          enrichment_next_attempt_at: null,
          enrichment_error: null,
          embedding: null,
          embedding_model: null,
        })
        .eq("id", id)
        .eq("enrichment_status", "pending")
        .eq("enrichment_attempt_count", expectedAttemptCount)
        .select("id");
      if (error) throw new Error("saving enriched description failed");
      return (data?.length ?? 0) > 0;
    },

    async saveEnrichmentFailure(
      id,
      expectedAttemptCount,
      attemptedAt,
      nextAttemptAt,
      errorDetail,
      exhausted,
    ) {
      const { data, error } = await client
        .from("content_items")
        .update({
          enrichment_status: exhausted ? "exhausted" : "pending",
          enrichment_attempt_count: expectedAttemptCount + 1,
          enrichment_last_attempt_at: attemptedAt.toISOString(),
          enrichment_next_attempt_at: nextAttemptAt?.toISOString() ?? null,
          enrichment_error: errorDetail.slice(0, 500),
        })
        .eq("id", id)
        .eq("enrichment_status", "pending")
        .eq("enrichment_attempt_count", expectedAttemptCount)
        .select("id");
      if (error) throw new Error("saving description retry state failed");
      return (data?.length ?? 0) > 0;
    },

    async saveEmbedding(id, embedding, model) {
      const vector = `[${embedding.join(",")}]`;
      const { data, error } = await client
        .from("content_items")
        .update({ embedding: vector, embedding_model: model })
        .eq("id", id)
        .is("embedding", null)
        .eq("enrichment_status", "completed")
        .not("summary", "is", null)
        .select("id");
      if (error) {
        throw new Error(`saving embedding for content item ${id} failed: ${error.message}`);
      }
      return (data?.length ?? 0) > 0;
    },

    async insertItems(source, items) {
      const rows = toContentItemRows(source, items);
      if (rows.length === 0) return [];

      // Upsert with `ignoreDuplicates` is an `insert … on conflict (url)
      // do nothing`: PostgREST's RETURNING yields only the actually
      // inserted rows, which also identifies new thumbnail candidates.
      const { data, error } = await client
        .from("content_items")
        .upsert(rows, { onConflict: "url", ignoreDuplicates: true })
        .select("id,url");
      if (error) {
        throw new Error(`inserting content items failed: ${error.message}`);
      }
      return data ?? [];
    },

    async listRecentThumbnailRows(since, through, limit, after) {
      let query = client
        .from("content_items")
        .select("id,url,thumbnail_url,published_at,sources!inner(feed_url,kind)")
        .eq("type", "article")
        .eq("sources.feed_url", NASA_RELEASES_FEED_URL)
        .eq("sources.kind", "rss")
        .gte("published_at", since.toISOString())
        .lte("published_at", through.toISOString())
        .order("published_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit);
      if (after) {
        query = query.or(
          `published_at.lt.${after.publishedAt},and(published_at.eq.${after.publishedAt},id.lt.${after.id})`,
        );
      }
      const { data, error } = await query;
      if (error) throw new Error(`Listing recent article thumbnails failed: ${error.message}`);
      return data.map((row) => ({
        id: row.id,
        url: row.url,
        thumbnailUrl: row.thumbnail_url,
        publishedAt: row.published_at,
      }));
    },

    async saveThumbnail(id, expected, thumbnail) {
      const update = client.from("content_items").update({ thumbnail_url: thumbnail }).eq("id", id);
      const { data, error } = await (expected === null
        ? update.is("thumbnail_url", null)
        : update.eq("thumbnail_url", expected)
      ).select("id");
      if (error) throw new Error(`Saving article thumbnail failed: ${error.message}`);
      return data.length > 0;
    },

    async updateSource(id, patch) {
      const payload = toSnakePatch(patch);
      if (Object.keys(payload).length === 0) return;
      const { error } = await client.from("sources").update(payload).eq("id", id);
      if (error) {
        throw new Error(`updating source ${id} failed: ${error.message}`);
      }
    },
  };
}
