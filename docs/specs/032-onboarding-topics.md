# 032 — Onboarding with topic picks

**Status:** Approved  
**Milestone:** Final (week 6)  
**Depends on:** 021 (`feed_preferences`, preference signals in the scorer), 030 (export covers `feed_preferences`)  
**Estimate:** 5 h implementation, plus about 1.5 h for the corpus import and the topic review

## Goal

A new user starts with a generic feed, because nothing is known about them yet. Show a short topic picker at the top of the feed until the user has a signal that personalizes the feed: they pick a few topics, each becomes a saved `more` preference, and the feed is personal right away. No LLM and no per-request OpenAI call: the topics and their embeddings are fixed and committed.

## Context

- Preferences as signals: [design.md §2.6](../design.md#26-natural-language-preferences) and [spec 021](021-natural-language-tuning.md). Personalization starts with an **eligible** like or an **eligible** `more` preference ([design.md §2.3](../design.md#23-cold-start)). An eligible like has an active-model embedding, a matching language mean, completed enrichment, and a nonblank summary. An eligible preference has the active model and at least one language mean. Clicks alone do not personalize. Liked signals are not limited by the candidate recency windows (scorer and `get_feed` in `20261127000200_add_click_signals_to_ranking.sql`).
- Spec 021 check 1 (`evaluation/results/preferences-021-check1.json`) measured the effect of one `more` preference against cold start on a fixed validation window. Precision@10 went from 0.20/0.20/0.20/0.00 to 0.90/0.50/0.80/0.60, a lift for all four personas but only 5/10 and 6/10 for Cars and Finnish sports. Those four preferences are in `evaluation/preferences.json`, with cached vectors in `evaluation/preference-embeddings.json`.
- Saving preferences: `lib/preference-tuning.ts` (service-role insert after `getClaims()`). The 20-preference cap is a `BEFORE INSERT` trigger raising `23514` (`20261123000000_create_feed_preferences_and_llm_usage.sql`); `id` is a primary key with a `gen_random_uuid()` default. The preference embedding helper accepts at most 10 inputs (`lib/evaluation-preferences.ts`).
- Home feed: `app/(app)/page.tsx` (`PersonalFeed` inside `Suspense`, `logFeedServed`); `revalidatePath` and cookies set in a server action rerender the current route (installed Next.js docs).
- Integration tests run from the explicit file list in `scripts/test-integration.mjs`.

## In scope

- A fixed catalog of up to 8 approved topics, with Finnish and English descriptions and committed embeddings.
- A topic review on fresh local content before the UI is wired.
- `has_positive_signal()`: a SQL check that matches the scorer's personalization rule.
- An onboarding card at the top of the feed, a retry-safe `saveOnboardingTopics` action, and a session-only dismissal.

## Out of scope

- A separate onboarding page or a multi-step wizard; reopening the picker after dismissal (Tune feed covers adding preferences).
- Topics in the guest preview.
- Free-text topics (Tune feed), `less` topics, or editing a topic's text.
- Changes to ranking, the scorer, or the evaluation.

## Design notes

**Topic catalog** (`lib/onboarding-topics.json`, imported only by a module marked `server-only`)

- Each topic has a stable `id`, a `label` (at most 40 characters), `description_fi` and `description_en` (one positive sentence each, at most 200 characters, as in spec 021), and `embedding_fi` and `embedding_en`. One `embedding_model` field covers all of them.
- Candidate topics:
  - **AI and software**, **Cars and machines**, **Science and space**, and **Finnish sports**, with the descriptions from `evaluation/preferences.json`.
  - **Cybersecurity**, **Finnish news and society**, **World news**, and **Culture and arts**, with new descriptions written in the same style.
  - The review below decides which are kept.
- Only IDs and labels reach the client. The file is about 150 KB and stays out of client bundles.
- A model change requires regenerating the catalog together with the SQL model and language means; regenerating the JSON does not migrate saved rows.

**`pnpm onboarding:embed`** (`scripts/onboarding-embed.mts`, refuses CI)

- For a topic whose descriptions equal a cached pair in `evaluation/preference-embeddings.json` with the same model, it copies those vectors. The other descriptions (8 for the four new topics) go through the existing preference embedding helper, at most 10 per request. It checks count, order, dimensions, and finite values, then writes the file.

**Topic review** (task 1, before any UI)

- **Corpus:** a fresh local import of the last 14 days of production content: a read-only export to `evaluation/snapshot/provisional/`, as on 27 Nov, which needs the user's approval each time. Then `supabase db reset` and `pnpm eval:import --provisional`. The `get_feed` windows use the wall clock, so an older import has too few articles.
- **`pnpm onboarding:check`** refuses non-local URLs and CI. With the service role it creates one disposable user for each run; it signs that user in with a separate user client and calls `get_feed` (limit 10):
  - once with no signals (the baseline);
  - then once per topic with only that topic saved, deleting it before the next one.
  It deletes the user in `finally` and writes `evaluation/onboarding/review.csv` (gitignored, titles only), plus a committed `evaluation/onboarding/summary.json` with topic IDs, row counts, and results.
- **Rule:** the user marks each of the first 10 rows of each topic, and of the baseline, as on-topic or not. A topic is approved at 7 of 10 or more. With fewer than 10 rows the topic is **not evaluable**, not failed: add content or run on a later import. A topic below 7 gets one rewrite of its descriptions and one re-check; if it is still below, it is dropped. The baseline is reported for comparison only. The catalog keeps only the approved topics; the topic IDs are then frozen for the demo script.

**When the card shows**

- `has_positive_signal() returns boolean`: `STABLE`, `SECURITY INVOKER`, empty search path, user from `auth.uid()`, executable by `authenticated` only. It is true when the caller has an eligible like or an eligible `more` preference, using exactly the scorer's predicates above.
- `PersonalFeed` calls it with the user's client. The card shows when it returns `false` and the dismissal cookie is absent. If the call fails, the card is omitted and the feed renders normally.
- After a like, the card disappears on the next feed load, not immediately.

**Onboarding card** (client component above the feed)

- Title: "What are you interested in?"; text: "Pick a few topics to personalize your feed. You can change them later in Tune feed."
- The approved labels as a multi-select `ToggleGroup`; 1 to 5 can be selected.
- **Show my feed** saves; **Not now** hides the card for this browser session. Each has pending and error states.

**`saveOnboardingTopics(topicIds)`** (server action)

1. Verify the user with `getClaims()`.
2. Validate at runtime: an array of 1–5 unique known topic IDs.
3. **Row identity:** each topic's row ID is a deterministic UUID v5 of the user ID and the topic ID (fixed namespace). A repeated or concurrent save therefore targets the same primary key.
4. Insert all selected rows in one batch with the service-role client and `on conflict (id) do nothing`. The values are only from the catalog: `id`, `user_id` from the claims, label, `direction: "more"`, both descriptions and vectors, and `embedding_model`. No LLM call and no `reserve_llm_call`.
5. On any insert error (including the cap trigger, which fires before conflict handling), re-read those IDs with the user's client:
   - If every selected row exists as `more`, the save succeeded (a replay).
   - If a selected row exists as `less` (flipped in Tune feed), return `flipped` with a message to change it in Tune feed.
   - Otherwise, if the error is the cap (`23514` with the cap message), return `limit_reached`; any other error, or a failed read, returns `save_failed`.
6. On success, `revalidatePath("/")` and `revalidatePath("/preferences/tune")`, and return the number of rows now present. The rerender from the action shows the personal feed. No extra `router.refresh()`: that would rerank and log another served page.

- A manual Tune feed preference with the same label is a separate row and is not deduplicated against.

**Dismissal**

- **Not now** calls `dismissOnboarding()`, which verifies the user and sets the cookie `poimio_onboarding_dismissed=1` with `HttpOnly`, host-only, `Path=/`, `SameSite=Lax`, `Secure` in production, and **no expiry** (a session cookie). The card returns in a new browser session until the feed is personal.
- `PersonalFeed` reads it with `await cookies()` inside the existing `Suspense` boundary.
- The cookie applies to the browser, not the account, so it is not part of the account export or deletion.

**Privacy and export**

- Topics become ordinary `feed_preferences` rows, so spec 030's export and deletion already cover them.
- The cookie section lists `poimio_onboarding_dismissed`: a session cookie that only remembers that the topic picker was dismissed in this browser session.

## Acceptance criteria

1. **Task 1 — catalog, embeddings, and topic review**
   1. Catalog test: unique IDs and labels, length limits, two 512-dimension finite vectors per topic, `embedding_model` equal to `EMBEDDING_MODEL_VERSION`; every retained, unchanged reused description equals `evaluation/preferences.json`, and its vectors equal the cached ones.
   2. Embed tests: cached vectors are reused; at most 10 inputs per request; invalid responses are rejected.
   3. `pnpm onboarding:check` runs on a fresh import. The user's review is recorded in `summary.json` and the AI log, and the catalog contains only approved topics (or the spec stops if fewer than 3 are approved).
2. **Task 2 — signal check, card, and actions**
   1. Integration tests for `has_positive_signal()`: false for a new user, for clicks only, for a like with a stale model or missing mean or incomplete enrichment, for a `less` preference only, and for a `more` preference with an ineligible model. True for an eligible like (including one older than the candidate windows) and for an eligible `more` preference. Another user's signals have no effect. Grants and attributes as above.
   2. Action tests: no claims → no reads or writes; invalid input → no writes; the service role is used only after the checks; the deterministic IDs and catalog-only values; a replay and two concurrent saves leave exactly one row per topic and report success; a replay at 20 preferences reports success; a flipped row returns `flipped`; the cap returns `limit_reached`; other errors and failed re-reads return `save_failed`; no LLM or quota call; dismissal sets the session cookie with the attributes above.
   3. Page and component tests: the card shows only when the check is false and there is no cookie; a failed check omits the card and keeps the feed; 1–5 selection limits; pending and error states; after saving, the feed rerenders once (one `logFeedServed` call) without the card.
   4. Integration test (added to `scripts/test-integration.mjs`): on a controlled fixture, saving a topic gives an eligible `more` preference, and `get_feed` returns a row with reason `preference` and that topic's label.
3. **Task 3 — privacy and docs**
   1. The privacy page's cookie section includes the text above.
   2. design.md §2.3 (onboarding topics as a cold-start aid, `has_positive_signal`) and §7 (the onboarding card) are updated; plan.md §7.1 marks the spec; the AI log entry follows AGENTS.md (the agent asks the user to confirm the model first).
4. **Every task:** `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; tasks touching the database also pass `pnpm test:integration` with 0 skipped on a reset local database. The topic review's import is done after the integration run, or on a separate reset.

## Tasks

- [ ] 1. Catalog, `pnpm onboarding:embed`, fresh import, `pnpm onboarding:check`, review, approved topics frozen (criterion 1).
- [ ] 2. `has_positive_signal()`, onboarding card, `saveOnboardingTopics`, `dismissOnboarding`, tests (criterion 2).
- [ ] 3. Privacy cookie text and docs (criterion 3).

## Decisions

- Topics are fixed and embedded once, so onboarding needs no LLM, no OpenAI call per user, and no LLM quota. The four reused vectors are copied from the spec 021 cache.
- Topics are reviewed on fresh content before the UI is built, so the card only offers topics that steer the feed. A thin corpus makes a topic "not evaluable", not failed.
- The card shows exactly when the scorer would give a cold-start feed (`has_positive_signal`), not on raw counts.
- Saves are made retry-safe by deterministic row IDs rather than label matching, so double submits and concurrent tabs cannot duplicate topics.
- Onboarding is a card on the feed rather than a page: it disappears by itself once the feed is personal and needs no "completed" flag or table.
- "Not now" is a session cookie: it is only a display hint and needs no long-term storage.
- The approved topic IDs are frozen before the demo script is written; generic-feed footage remains a fallback for the video.

## Open questions

- None.
