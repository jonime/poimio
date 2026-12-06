# Search implementation, review, and docs (spec 035, tasks 1–3)

- **Date:** 2026-12-06
- **Tool:** Copilot SDK in VS Code
- **Model:** Gemini 4 Hydrogen

## What the AI did

Implemented spec 035 across all three tasks:

1. **SQL, usage limit, metrics fix, benchmark, and review:**
   - Added `search_items(p_query extensions.vector, p_limit integer default 20)` with midpoint query centering ($q' = q - (\mu_{fi} + \mu_{en})/2$), 512-dimension and zero-norm guards, 30-day active-source candidate filtering (including rated and opened items, excluding hidden sources), 0.74 near-duplicate walk, and post-walk `feedback_kind` join.
   - Extended `llm_usage.kind` and `reserve_llm_call` to support `search` (30 calls per rolling 24 hours, separate from the 10-call `preferences` limit) and filtered `usage_metrics()` reservations to `kind = 'preferences'`.
   - Added `lib/search.integration.test.ts` to `scripts/test-integration.mjs`.
   - Added `evaluation/search/queries.json` and `scripts/search-check.mts` (`pnpm search:check`).
   - Benchmark on 1,181 eligible items (30-day window, limit 20): cold 22.3 ms, warm p50 10.8 ms, warm p95 14.4 ms (< 300 ms budget).
   - Review check (`evaluation/search/summary.json`):
     - Floor 0.10: 64.5% precision (129/200), 10/10 queries >= 3 results, 2/3 designated cross-language hits (`fi->en` 2/2, `en->fi` 0/1).
     - Floor 0.15: 64.5% precision (129/200), 10/10 queries >= 3 results, 2/3 designated cross-language hits (`fi->en` 2/2, `en->fi` 0/1).
     - Floor 0.20: 70.5% precision (124/176), 10/10 queries >= 3 results, 2/3 designated cross-language hits (`fi->en` 2/2, `en->fi` 0/1; `q08-climate` had a relevant `en->fi` hit at rank 4).
     - Blind top-5 comparison: `midpoint` 76.0% (38/50; fi->fi 10/17, fi->en 6/8, en->fi 1/2, en->en 21/23) vs `draft` 76.0% (38/50; fi->fi 11/17, fi->en 5/8, en->fi 1/2, en->en 21/23).
   - Updated `search_items` floor to 0.20 in `20261206000100_set_search_items_floor.sql`.

2. **Action, page, and navigation:**
   - Disabled server-function argument logging in `next.config.ts` (`logging.serverFunctions: false`) and added `/search` to `proxy.ts`.
   - Updated `embedPreferenceDescriptions` to use `readLimitedJson` with a 1 MB cap.
   - Implemented `lib/search.ts`, `app/search/actions.ts`, `app/(app)/search/page.tsx`, and `app/(app)/search/search-form.tsx` with `useActionState`, remaining-count display, compact link rows, and unit/component tests.
   - Added `Search` to `components/app-nav.tsx` for signed-in users with an icon fallback below `sm`.

3. **Privacy and documentation:**
   - Updated `app/(app)/privacy/page.tsx`, `docs/design.md` (§2.5, §6.8, §7), `docs/plan.md` (§7.1), and ticked off all tasks in `docs/specs/035-search.md`.

## What I decided, changed, or verified

- Delegated the 200-row relevance judging in `evaluation/search/review.csv` to the AI against the rubrics.
- Accepted floor 0.20 and proceeded to Task 2 after `q06-fi-politics` (dominated by `Yle — News in English`) missed the designated `en->fi` top-5 check while `q08-climate` demonstrated `en->fi` retrieval.
- Confirmed the model name (`Gemini 4 Hydrogen`) for this entry.
- Verified `pnpm lint`, `pnpm typecheck`, `pnpm test` (89 files, 936 tests passed), `pnpm build`, and `pnpm test:integration` (17 files, 169 tests passed, 0 skipped) on a reset local database.
