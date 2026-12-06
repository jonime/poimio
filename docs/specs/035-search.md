# 035 — Search in your own words

**Status:** Approved  
**Milestone:** Final (weeks 6–7)  
**Depends on:** 033 (related-items walk, compact link rows), 021 (`llm_usage`, `reserve_llm_call`), 022 (hidden sources)  
**Estimate:** 5 h implementation; setup, the review, and human judgments about 2 h, time-boxed before UI work

## Goal

Let a signed-in user search recent items by meaning, in Finnish or English, and get matches in both languages. For example, "sähköautot" also finds English articles about electric cars. One embedding call per search; the LLM never ranks, and results are ordered by similarity in the database.

## Context

- Centered similarity, eligibility, and the near-duplicate walk: [spec 033](033-more-like-this.md) (`get_similar_items`, `20261204000200_create_get_similar_items.sql`) and the compact related rows (`app/feed/similar-items.tsx`).
- Language centering: items are centered with their language's mean; a query's language is unknown. Preferences handle this with one sentence per language (spec 021). A search query has only the user's text.
- Per-user limits: `llm_usage` and `reserve_llm_call` currently allow only the `preferences` kind (`20261128000100_remove_interest_summaries.sql`).
- Embedding requests: `embedPreferenceDescriptions` in `lib/evaluation-preferences.ts` (at most 10 inputs, 10 s timeout, response size limit, dimension and finite checks).
- Privacy page: OpenAI receives public titles and descriptions, and Tune feed request text (`app/(app)/privacy/page.tsx`).
- Next.js logs server function calls with their arguments during development by default (`logging.serverFunctions` in the installed docs); `next.config.ts` does not set it.
- Usage metrics count every `llm_usage` row as a preference-call reservation (`20261201000100_usage_metrics.sql`).
- PostgreSQL ignores `vector(512)` type modifiers on function arguments, so dimensions are not enforced by the signature. Preference vectors are sent as bracketed strings (`lib/preference-tuning.ts`).
- The related-items benchmark measured about 39 ms median with 3,282 candidates and limit 5 (spec 033 AI log).

## In scope

- A **Search** page at `/search`, in the main navigation for signed-in users.
- `searchItems(query)` server action: verify, limit, embed, and query.
- `search_items(p_query vector(512), p_limit)`: a read-only SQL function.
- A `search` usage kind with a daily limit.
- A review check that also chooses the similarity floor.
- `logging.serverFunctions: false`, and a metrics fix so search reservations are not counted as preference calls.

## Out of scope

- Keyword or full-text search, filters, sorting, or pagination beyond the first 20 results.
- Searching items older than 30 days, the guest preview, or search history.
- Feedback buttons on results (links only, as in spec 033).
- Storing or logging queries; caching results.

## Design notes

**`searchItems(prevState, formData)`** (server action used with `useActionState`)

1. Verify the user with `getClaims()`.
2. Validate at runtime: `query` is a string, trimmed, 2–200 characters.
3. Reserve one call with `reserve_llm_call('search')`. The limit is 30 per rolling 24 hours, counted separately from the 10 `preferences` requests, with the existing per-user lock.
   - `false` → `limit_reached`;
   - `null` or an RPC error → `unavailable` ("Search is unavailable right now").
   No OpenAI request is made in either case.
4. Embed the query with the existing request code: one input, `text-embedding-3-small@512`, 10 s timeout. The response is read with `readLimitedJson` and a 1 MB cap; count, dimensions, and finite values are checked. There is no automatic retry, and a failure after a successful reservation still uses one search.
5. Serialize the vector as a bracketed string and call `search_items` through the user's client (`supabase.rpc`, POST). Return the rows and the remaining count.
- **Remaining count:** read with the user's client on page load and after every attempt; shown as "_n_ searches left in the last 24 hours". If the read fails, it shows "unavailable".
- **No query logging:** `next.config.ts` sets `logging.serverFunctions: false`. Poimio code never logs query text, vectors, request or response bodies, or raw provider errors; logs contain status codes only. The text goes only to OpenAI. Query text is never stored or put in a URL.

**`search_items(p_query extensions.vector, p_limit integer default 20)`**

- `STABLE`, `SECURITY INVOKER`, empty search path; raises when `auth.uid()` is null; execute revoked from `PUBLIC` and `anon`, granted to `authenticated`. `p_limit` is clamped to 1–20.
- **Input checks** before any distance operation: a null vector, a vector that is not 512-dimensional, or one with zero length after centering returns no rows.
- **Candidates:** eligible items (as in spec 033) from active sources, published in the last 30 days and not in the future, excluding the caller's hidden sources. Rated and opened items are **included**: search is a lookup, and the user may look for something they have read.
- **Query centering (default):** the query is centered once with the midpoint of the two language means, $q' = q - (\mu_{fi} + \mu_{en})/2$. Each item is centered with its own language mean, as everywhere else. The score is $\cos(q', \text{item} - \mu_{\text{item}})$: one query direction, no language detection, and the same query vector for every candidate.
- **Floor:** candidates below the floor $F$ are dropped. $F$ is a constant chosen by the review from {0.10, 0.15, 0.20}.
- **Order and variety:** filter first, score each candidate once, then order by score descending and `id`. Then walk without an early cap, as in spec 033: a candidate is skipped when its centered similarity to an accepted result is ≥ 0.74.
- **Feedback:** the caller's feedback is attached with a left join on `(caller, item_id)` after the walk.
- **Returns:** `id`, `url`, `title`, `source_name`, `language`, `type`, `published_at`, `score`, `feedback_kind`.
- **Latency:** at representative 30-day volume and limit 20, the warm RPC p95 must be under 300 ms. Measured before UI work, with candidate count, one cold call, and warm p50 and p95. Submit-to-results time is measured separately. No vector index without evidence.

**Search page** (`/search`)

- "Search" is added to the main navigation after History, for signed-in users only. If the text navigation overflows at 320 px, Search is shown as a labelled icon link ("Search") instead.
- The page verifies the user with `getClaims()` itself and redirects without one; `/search` is added to the session-refresh routes in `proxy.ts`. Auth and the initial remaining count load inside a `Suspense` boundary, as on History.
- A client form with `useActionState`:
  - a `Field` with an `Input` (label "Search", placeholder "e.g. sähköautot or Mars missions", 200-character limit);
  - a **Search** button, disabled while pending;
  - a live status region that announces completion or errors.
  The query never appears in the URL.
- Results reuse only the compact link row from spec 033 (`app/feed/similar-items.tsx`): an HTTP(S) link (new tab), source, relative time, a Video badge, and a language badge ("Suomeksi" or "In English") on every row. A rated item also gets a badge: `like` → "Liked", `seen` → "Seen". There is no badge for `not_interested`, for unrated items, or for items that were only opened. The related list's container (five rows, card language, open and close) is not reused.
- States: pending, an error with **Try again**, `limit_reached` ("Daily search limit reached. Try again later."), `unavailable`, and empty ("Nothing similar in the last 30 days.").
- Opens from search are not recorded (spec 026 records feed opens only).

**Review check** (task 1, before the UI)

- **Queries:** `evaluation/search/queries.json` is committed before the first run, with a one-line relevance rubric per query. It has 10 queries, 5 Finnish and 5 English, on topics the active sources cover. Three are designated cross-language cases, covering both directions: at least one Finnish query expected to match English items, and at least one English query expected to match Finnish items.
- **Pinned input:** the check runs on a fresh local import (as in spec 032). The snapshot manifest hash, the means, and an as-of time are recorded. The query embeddings are computed once and cached in `evaluation/search/query-embeddings.json`, so grading can be rerun without another import or embedding call.
- **`pnpm search:check`** refuses non-local URLs and CI. It uses a disposable user (deleted in `finally`) and a local-only calibration call, not a public floor parameter. It runs the shipped ranking and walk at $F = 0.10$ and limit 20, plus the draft alternative (the higher of the query centered with the Finnish mean and with the English mean) for comparison.
  - It saves query, result IDs, ranks, scores, and languages to the committed `evaluation/search/summary.json`.
  - It writes `review.csv` (gitignored, titles) for judging.
  - Each higher floor keeps a prefix of the 0.10 output, so all floors are judged from one run.
- **Blind comparison** (diagnostic): the pooled top 5 per query from both centerings is labelled without showing which method produced a row. The report gives relevant hits by query language and result language for each method. If the default fails the gate, stop and discuss; no more variants are added.
- **Judging:** the user marks each row relevant or not by the rubric. Incomplete judgments fail the check.
- **Precision** for a floor is the number of relevant retained rows divided by all retained rows, with both counts reported.
- **Rule:** choose the lowest floor that meets all three conditions:
  - precision ≥ 70%;
  - at least 8 of 10 queries with 3 or more results;
  - a relevant opposite-language hit in the top 5 in at least two of the three designated cases, covering both directions.
  If no floor qualifies, stop and discuss.
- If the gate passes, one verified cross-language query is chosen for the "Find more" scene of the final video. "More like this" remains the fallback if live results drift.

## Acceptance criteria

1. **Task 1 — SQL, usage kind, metrics fix, benchmark, and review**
   1. Migration: `search_items` with the attributes and grants above. `llm_usage.kind` and `reserve_llm_call` accept `search` (30 per 24 hours, counted per kind, with the existing locking and window behavior). `anon` is denied. The usage-metrics `reservations` set is filtered to `kind = 'preferences'`.
   2. Integration tests with controlled vectors (added to `scripts/test-integration.mjs`):
      - the midpoint-centered score, a cross-language match, the floor, and the tie order;
      - the walk skips a near-duplicate and still fills the limit from later rows;
      - exclusion of hidden and inactive sources, old, future, and ineligible items;
      - rated and opened items are included, with `feedback_kind`;
      - null, wrong-dimension, and zero vectors return nothing; the limit clamp;
      - another user's hidden sources and feedback have no effect;
      - the bracketed-string vector through an authenticated `supabase.rpc` call;
      - two concurrent reservations at 29 allow exactly one; expiry after 24 hours; the `search` and `preferences` limits are independent;
      - search reservations change neither the preference-call count nor the contributing-user cohort in `usage_metrics`.
   3. The benchmark (count, cold call, warm p50 and p95) is recorded in the AI log and meets the budget.
   4. `pnpm search:check` runs, all rows are judged, $F$ is set by the rule, and `summary.json` and the AI log record precision, coverage, and the cross-language hits per floor and per method.
2. **Task 2 — action and page**
   1. Action tests: no claims or invalid input → no reservation and no fetch; the reservation happens before any fetch; `false` → `limit_reached`, null or an RPC error → `unavailable` with no fetch; an oversized embedding response fails; a successful reservation followed by an RPC failure still counts; nothing is logged beyond status codes; only the user's client calls `search_items`.
   2. Page and component tests:
      - the navigation entry only when signed in, and the icon fallback at narrow widths; the redirect without a user;
      - the form posts without changing the URL, the button is disabled while pending, and the live status announces results;
      - the remaining count on load and after each attempt, and "unavailable" when the read fails;
      - rows with HTTP(S)-only links and the Video, language, and Liked or Seen badges (none for `not_interested`, unrated, or opened);
      - all states; no click recording.
   3. `pnpm build` passes. A browser check at 320 px and desktop widths, with the keyboard, is recorded. A synthetic marker query is absent from `next dev` output and from Vercel Preview runtime logs (and any configured drains).
3. **Task 3 — privacy and docs**
   1. The privacy page says: "When you search, Poimio sends your search text to OpenAI to find similar items, under OpenAI's API data policy. Poimio does not store or log your search text. An account-linked record of the search's kind and time counts toward the daily limit."
   2. design.md §2.5 (search as an embedding-only use, midpoint query centering, the limit), §6 (`llm_usage` kinds), and §7 (Search page) are updated; plan.md §7.1 marks the spec; the AI log entry follows AGENTS.md (the agent asks the user to confirm the model first).
4. **Every task:** `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; tasks touching the database also pass `pnpm test:integration` with 0 skipped on a reset local database.

## Tasks

- [ ] 1. `search_items`, `search` usage kind, metrics fix, integration tests, benchmark, `pnpm search:check`, review, floor (criterion 1). Time-boxed; stop if the gate fails.
- [ ] 2. `searchItems`, Search page, navigation (criterion 2).
- [ ] 3. Privacy text and docs (criterion 3).

## Decisions

- Embeddings only, with one OpenAI call per search: no LLM rewrites the query or ranks results.
- The query is centered with the midpoint of the two language means: one query direction for every candidate, no language detection. The draft's "better of two centerings" is only a diagnostic comparison in the review.
- A daily limit (30) protects the OpenAI budget; it reuses `reserve_llm_call` with a new kind, and metrics count only `preferences` reservations as preference calls.
- Queries go through a server action, not the URL, and server function logging is turned off, so query text does not reach request logs or browser history.
- Rated and opened items stay in search results, unlike the feed, because search is for finding things.
- The similarity floor is chosen by a pinned, blind review on fresh content, including a gate on cross-language hits, because cross-language matching is the point of the feature.
- The SQL and the review run before any UI, so a slow or unhelpful search is caught early; "More like this" remains the demo fallback.

## Open questions

- None.
