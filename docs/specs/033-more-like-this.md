# 033 — More like this

**Status:** Approved  
**Milestone:** Final (week 6)  
**Depends on:** 025 (centered similarity, 0.74 near-duplicate threshold, grouping), 022 (hidden sources, masking), 026 (opened items, History), 032 (eligibility predicates in `has_positive_signal()`)  
**Estimate:** 6 h, with the SQL benchmark and the review check time-boxed to 2 h

## Goal

From any card, show a few items that are most similar to it, in Finnish and English. It is the most direct way to see the recommender's embeddings at work, and lets the user follow a topic without changing their feed settings. Embeddings only; no LLM. This first version shows links only.

## Context

- Centered similarity and eligibility: [design.md §2.1](../design.md#21-interest-scoring-nearest-liked-item). An eligible item has an active-model embedding, a matching language mean, completed enrichment, and a nonblank summary (scorer, and `has_positive_signal()` in `20261204000100_add_has_positive_signal.sql`). `public.centered_similarity` (`20261029000001_create_get_feed.sql`) centers both vectors on every call.
- Near-duplicates: centered similarity ≥ 0.74 regardless of language (spec 025). None of the 28 confirmed Finnish–English same-event pairs reaches 0.74 (0.26–0.67, median 0.51), and the feed's cross-language grouping is disabled. So 0.74 removes near-copies, not every version of a story.
- Random pairs: the 95th percentile of **centered** similarity for random Finnish–English pairs is 0.164 (0.325 raw) (`evaluation/crosslingual/score.json`).
- Authenticated users can read all `content_items` and `sources` rows; the active and recent limits apply only to the guest preview (spec 008).
- There is no vector index. About 150–360 items are published per day.
- Feed windows today: articles 7 days, videos 30 days ([design.md §2.2](../design.md#22-final-ranking-and-exploration)).
- Cards: Feed and History use `ContentCard`, whose title link is stretched over the whole card (`components/content-card.tsx`). Liked renders its own card with the same pattern (`app/(app)/liked/liked-list.tsx`). Feed cards also handle swipe gestures on the card (`app/feed/feed-list.tsx`). Only feed cards have a `⋯` menu (**Hide _source_**).

## In scope

- `get_similar_items(p_item_id, p_limit)`: a read-only SQL function.
- A **More like this** menu item on Feed, Liked, and History cards that opens a list of up to 5 links directly below the card.
- An SQL benchmark and a review check, both before the UI.

## Out of scope

- Feedback buttons on related items (a later version could add them with shared per-item state across the page).
- Recording opens from related links (spec 026 records opens only from feed title and member links) or logging related items as served (spec 029).
- A separate page, dialog, or sheet; nested "More like this" on related items.
- The guest preview; changes to ranking or the feed.

## Design notes

**`get_similar_items(p_item_id uuid, p_limit integer default 5)`**

- `STABLE`, `SECURITY INVOKER`, empty search path. It raises an error when `auth.uid()` is null. Execute is revoked from `PUBLIC` and `anon` and granted to `authenticated`. `p_limit` is clamped to 1–10.
- **Anchor (the card's item):** any eligible item, including old items, rated or opened items, and items from hidden or inactive sources. A missing or ineligible anchor, or one whose centered vector has zero length, returns no rows.
- **Candidates** (all of these apply only to candidates):
  - eligible items from active sources;
  - published within the window and not in the future. The window is 30 days for articles and videos, chosen to give related items more reach than the feed. If the benchmark misses its target, fall back to the feed windows (articles 7 days, videos 30 days);
  - not the anchor, not in `p_exclude_ids` (below), not from the caller's hidden sources, not rated (any feedback kind) and not opened by the caller;
  - centered similarity to the anchor below 0.74 (near-duplicate removal, any language) and at least **0.20**.
- `get_similar_items` takes a third parameter `p_exclude_ids uuid[] default '{}'` (at most 20 IDs). The feed passes the card's visible "Also covered by" member IDs, so a member already shown on the card does not reappear.
- **Computation:**
  1. Filter the candidates first.
  2. Compute each centered vector and its similarity to the anchor once, in a set-based query.
  3. Walk the survivors by similarity descending, then `id`, in a small PL/pgSQL loop: a candidate is skipped when its similarity to an already accepted result is ≥ 0.74. The loop stops at `p_limit`.
  There is no all-pairs comparison and no early cap before the walk.
- The 0.20 floor is provisional: it is just above the centered 95th percentile of random Finnish–English pairs, but that figure comes from random pairs, not top results among thousands of mixed-language candidates. There is no language quota.
- **Returns:** `id`, `url`, `title`, `source_name`, `language`, `type`, `published_at`, `similarity`.

**Menu item**

- Feed cards: **More like this** is added to the existing `⋯` menu, above **Hide _source_**.
- Liked and History cards get a `⋯` menu with only **More like this**, using the same `DropdownMenu` pattern and accessible label ("More actions for _title_").
- Choosing it again, or **Close** in the list, collapses the list. Each card's list is independent.

**Related list** (directly below the card)

- It renders as a sibling directly after the card element, outside the stretched title link and the swipe area, so taps, clicks, and keys in the list never reach the parent card. On the feed it sits inside the same wrapper that hides the card when its source is hidden, so masking hides both. It keeps its open state and loaded rows through Hide → Undo.
- It is a region labeled "More like _title_" with up to 5 rows. Each row is an HTTP(S) link (new tab, `noopener noreferrer`) with the title, then the source name, relative time, a "Video" badge for videos, and a language badge ("Suomeksi" or "In English") only when the language differs from the card's.
- **Focus:** on opening, focus moves to the region's heading. **Close** returns focus to the card's menu trigger.
- **States:** a loading skeleton, an error message with **Try again**, and the empty text "No similar items right now."
- **Data:** a server action `loadSimilarItems(itemId, excludeIds)` verifies the user with `getClaims()`, validates the UUIDs (at most 20 exclusions), and calls the function with the user's client. Results are not cached between openings.

**Benchmark** (task 1, before UI)

- On a local database with 30 days of representative content (a fresh read-only production export, approved by the user, or the existing import time-shifted into the window, frozen files untouched), call the function as an authenticated user for 10 anchors.
- Record the candidate count, the warm median and 95th percentile of 10 calls each, and one cold call.
- Target: warm median under 300 ms. If missed, switch to the feed windows and measure again; if still missed, stop and discuss.

**Review check** (task 1, before UI)

- `pnpm related:check` refuses non-local URLs and CI, and uses the same database as the benchmark. It picks 10 fixed anchors, stratified as 4 Finnish articles, 4 English articles, and 2 videos: the newest eligible items of those kinds from distinct sources. Their IDs are written to `evaluation/related/anchors.json` (committed) so re-checks use the same anchors.
- It writes `evaluation/related/review.csv` (gitignored, titles) for the user to mark each row related or not. A committed `summary.json` records IDs, similarities, languages, and verdicts.
- **Coverage:** the number of returned rows (at most 50). With fewer than 40 rows, the result is inconclusive: report it, and do not change the floor for that.
- **Precision:** the share of rows marked related. The target is at least 70%. Below target, try 0.25 once on the same anchors; if still below, stop and discuss.
- Cross-language rows are counted and reported, not gated. One anchor with a good cross-language result is noted for the demo.

## Acceptance criteria

1. **Task 1 — function, benchmark, and review**
   1. `supabase db reset` applies the migration; attributes, the `auth.uid()` guard, and grants as above; `anon` is denied.
   2. Integration tests with controlled vectors, added to `scripts/test-integration.mjs`:
      - results are ordered by similarity; the 0.20 floor holds; near-duplicates of the anchor (≥ 0.74) are removed in both languages; the walk skips a candidate ≥ 0.74 to an accepted result and still fills the limit from later rows;
      - candidates are excluded when they are: listed in `p_exclude_ids`, from hidden or inactive sources, rated, opened, outside the window or in the future, or ineligible;
      - anchors: old, opened, rated, hidden-source, and inactive-source anchors work; missing, ineligible, and zero-vector anchors return nothing;
      - a cross-language match is returned; limit and exclusion clamps;
      - another user's ratings, opens, and hidden sources have no effect.
   3. The benchmark result (candidate count, warm median and p95, cold call, chosen window) is recorded in the AI log and meets the target or the fallback rule is applied.
   4. `pnpm related:check` runs; the coverage, the precision verdict, the floor used, and the demo anchor are recorded in `summary.json` and the AI log.
   5. `pnpm test:integration` passes with 0 skipped on a reset local database.
2. **Task 2 — menu and related list**
   1. Action tests: no claims, an invalid ID, or more than 20 exclusions → no RPC; errors return a generic failure.
   2. Component tests on Feed, Liked, and History:
      - the menu item opens and closes the list, and focus moves as specified;
      - the loading, error with retry, and empty states;
      - up to 5 rows, HTTP(S)-only links, and the Video and language badges;
      - on the feed, the card's member IDs are passed as exclusions;
      - a hidden feed card hides its list, and Undo restores it open with the same rows.
   3. Browser check (Playwright or manual, recorded in the AI log): on a phone-sized and a desktop viewport, clicking, tapping, and pressing Enter on a related link opens only that link. It never navigates the parent card, records a click, starts a swipe, or changes feedback.
3. **Task 3 — docs**
   1. design.md §2 (related items: anchor rules, window, floor, near-duplicate removal) and §7 (menu item and list) are updated; plan.md §7.1 marks the spec; the AI log entry follows AGENTS.md (the agent asks the user to confirm the model first).
4. **Every task:** `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; tasks touching the database also pass `pnpm test:integration` with 0 skipped.

## Tasks

- [ ] 1. `get_similar_items` with tests; benchmark; `pnpm related:check` and review (criterion 1). Time-boxed to 2 h for the benchmark and review.
- [ ] 2. `loadSimilarItems`, menu items, related list on Feed, Liked, and History, browser check (criterion 2).
- [ ] 3. Docs (criterion 3).

## Decisions

- Links only in this version: feedback on related rows would need shared state with the feed card for the same item and would change the Liked and History lists while the panel is open.
- The list sits directly below the card, not inside it, so the card's stretched link and swipe gestures never catch its taps; it also avoids a modal dialog on phones.
- The action lives in the `⋯` menu; Liked and History get a menu with only this action.
- 0.74 is near-duplicate removal, not a promise of one result per story; cross-language coverage of the same event may still appear and is useful there.
- Any eligible item can be the anchor; age, visibility, and the caller's ratings and opens limit only the candidates.
- The SQL is benchmarked and the results reviewed before any UI work, so a slow or unhelpful query is caught early.
- The 0.20 floor is provisional and is checked by the review.

## Open questions

- None.
