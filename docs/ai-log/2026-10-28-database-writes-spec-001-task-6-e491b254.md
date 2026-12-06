# Database writes (spec 001 task 6)

- **Date:** 2026-10-28
- **Tool:** OpenCode agent
- **Model:** Qwen3 27B (MTPLX)

## What the AI did

Implemented `lib/db.ts`: narrow `IngestDb` interface (`listActiveSources`, `insertItems`, `updateSource`) with a supabase-js service-role adapter (`createIngestDb`, fails fast on missing env vars); `toContentItemRows` row mapping (language copied from source, empty summary → null, non-http(s) URLs skipped) and `patchForOutcome`/`recordSourceOutcome` for source status (fetch error keeps conditional-GET state, parse failure clears it so the feed is re-fetched unconditionally); 12 unit tests with a fake DB plus 6 opt-in integration tests (`SUPABASE_INTEGRATION=1`) against a real Postgres covering on-conflict dedup, first-source-wins, and status updates

## What I decided, changed, or verified

Added `@supabase/supabase-js` 2.118 (listed in the AGENTS.md/design §5 stack but not yet in package.json); used `upsert(…, { ignoreDuplicates: true })` since this major version of the client has no `.onConflict()` builder; verified lint/typecheck/tests (58/58 unit) and all 6 integration tests against a clean local `supabase db reset`, with test rows cleaned up afterwards
