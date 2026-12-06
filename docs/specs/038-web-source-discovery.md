# 038 — Web-search source discovery

**Status:** Implemented<br>
**Milestone:** Final (week 7)  
**Depends on:** 027 (catalog release: candidates, runs, lease, scoring), 036 (`discoverManualSource`, manual candidate approval), 001 task 15 (SSRF-safe transport, done), 021 (`reserve_llm_call`)  
**Estimate:** 5 h, plus a short live smoke check

## Goal

Let an admin find new sources on the web: type up to three topics, an LLM with web search suggests sites, and existing deterministic code finds their feeds, validates and scores them, and stores them as candidates for the existing approve or reject flow. This replaces the deferred stage (b) of spec 027 (task 4), reusing what specs 027 and 036 already built.

## Context

- Candidates and runs: `source_candidates.origin` and `source_discovery_runs.kind` already accept `web_search`; the scan lease supports it (`20261128000200`, `20261128000300`, `20261206000200`).
- Website to feed: `discoverManualSource(input)` in `lib/manual-source-discovery.ts` fetches through `fetchPublicUrl`, finds the RSS or Atom autodiscovery link (`findFeedLink`), detects `fi` or `en`, and validates the feed (spec 036).
- Scoring: `assessDiscoveryFeed` and `scoreDiscoveryCandidate` in `lib/source-discovery.ts`; the scan flow (loading the scoring context, in-memory embeddings, saving candidates, run bookkeeping) is private to `scanInactiveCatalog` in `lib/source-discovery-scan.ts`.
- Approval: `decide_source_candidate` (`20261206000300_approve_manual_candidates.sql`) supports `catalog` and `manual`, and returns `unsupported` for `web_search`.
- LLM limit: `reserve_llm_call` accepts `preferences` and `search` (`20261206000000_create_search_items.sql`); usage metrics count only `preferences`.
- Responses parsing: `completedResponseText` in `lib/openai-response.ts` rejects any output other than `message` and `reasoning`, so web-search tool records need their own parser.
- Admin page: `app/(app)/admin/sources/` (actions in `actions.ts`); privacy page: `app/(app)/privacy/page.tsx`.

## In scope

- A `source_discovery` usage kind (5 per rolling 24 hours per admin).
- A shared "evaluate feeds" step, extracted from the catalog scan and used by both catalog and web runs.
- `searchWebForSources(topics)`: one LLM call with web search, a strict parser, then validation and scoring of each suggested site.
- Web candidates in the existing admin list and decision function.
- A topic field and a **Search the web** button on the admin page; privacy text.

## Out of scope

- Topics from user data (interest summaries were cut; topics are typed by the admin).
- YouTube channels from web search (manual submission covers them).
- Scheduled or automatic web searches; following outbound links.
- Changes to ingestion limits (spec 019) or to how sources are approved for catalog and manual candidates.

## Design notes

**Usage kind**

- A migration adds `source_discovery` to `llm_usage.kind` and to `reserve_llm_call` with a limit of 5 per rolling 24 hours, counted per kind, with the existing lock. Metrics are unaffected (they count `preferences` only).

**Shared feed evaluation**

- The per-feed part of `scanInactiveCatalog` is moved into `evaluateDiscoveryFeeds(client, feeds, run)`, with unchanged behavior. It takes a list of `{ feedUrl, name, siteUrl, language, origin, sourceId? }` and handles:
  - fetching and validating each feed;
  - in-memory embedding within the existing limits;
  - scoring with the existing context (relevance, the 3-user rule, and the admin fallback);
  - saving candidates with the existing status transitions;
  - the deadline and batches.
- Both the catalog scan and the web search call it. The existing catalog scan tests must pass unchanged.

**`searchWebForSources(topics)`** (admin server action)

1. Verify the admin as in spec 027 (`getClaims()`, then `is_admin()` exactly `true`); otherwise `not_found`.
2. Validate: an array of 1–3 strings, each 1–40 characters after trimming.
3. Take the scan lease (`web_search`); if a scan is running, return `scan_running`.
4. Reserve one call with `reserve_llm_call('source_discovery')`: `false` → `limit_reached`; `null` or an error → `unavailable`. No OpenAI request in either case.
5. One `gpt-6-luna` Responses API request through plain `fetch`, configured as:
   - the built-in web search tool, `store: false`, at most 1,500 output tokens;
   - a 60 s timeout and a response body of at most 256 KB, read with `readLimitedJson`;
   - a fixed instruction in `instructions`, asking for active, reputable Finnish or English websites that publish RSS or Atom feeds on the given topics;
   - the topics sent as untrusted data, and nothing else;
   - a strict JSON schema: `{ sites: [{ name (≤ 80), site_url, reason (≤ 200) }] }`, at most 10 sites.
6. **Parser** (`lib/web-search-response.ts`): the response must be `completed`, with output records that are only `reasoning`, completed web-search tool calls, and exactly one completed `message` whose `output_text` parses and validates against the schema. Anything else fails the run, and the reservation still counts. Invalid individual sites (non-HTTP(S) URL, over-long fields) are dropped.
7. **Sites to feeds:** HTTP(S) `site_url`s only, deduplicated by host. For each site, call `discoverManualSource(site_url)`, which fetches through the safe transport, so LLM URLs are never trusted without fetching.
   - A site with no feed, a blocked or failed fetch, or an unsupported language is recorded on the run as host and code, with no candidate.
   - A feed URL that is already a source is recorded as `already_known`.
8. The remaining feeds go to `evaluateDiscoveryFeeds` with origin `web_search` and the model's `reason` stored as `llm_reason`. Each candidate is validated and scored exactly like a catalog candidate.
9. Release the lease and return the counts: proposed, candidates stored, already known, failed.

- Topics, prompts, and raw responses are never stored or logged; logs contain status codes only.

**Approval**

- `decide_source_candidate` treats `web_search` like `manual`: approval inserts the source (`kind = 'rss'`, the candidate's name, feed URL, site URL, and language, `is_active = true`) in the same transaction, with the same conflict and repeat handling. Reject is unchanged.

**Admin page**

- A **Search the web** section: a field for 1–3 topics (one per line or comma-separated, validated on the client and the server), the button, the remaining searches in the last 24 hours, pending and error states (`scan_running`, `limit_reached`, `unavailable`), and the result counts.
- Web candidates appear in the existing candidate list with an "Web search" origin badge, their scores, and the model's reason as plain text labeled "Suggested by AI: …". Site links are HTTP(S) only. Run-level failures are shown in the run summary.
- The existing rollout note applies: approve a few sources at a time and watch scheduled ingestion.

**Live smoke check** (task 1, before the UI)

- One real search with two topics on local Supabase, run by the agent with the user's approval. It confirms that `gpt-6-luna`, the web search tool, and the strict schema work together. A sanitized copy of the response (no titles beyond the sites' names) is committed as a test fixture.
- If the combination is not supported, stop and discuss; there is no fallback model in this spec.

**Privacy page**

- In "Source discovery": "Administrators can search the web for new sources. Only the topics an administrator types are sent to OpenAI for this; no user data is included."

## Acceptance criteria

1. **Task 1 — usage kind, shared evaluation, search, and smoke check**
   1. Migration: the `source_discovery` kind and its limit; `decide_source_candidate` approves `web_search` candidates. Integration tests:
      - the 5-per-24-hours limit, independent of other kinds;
      - web approval inserts an active source, a conflicting feed URL gives the existing result, and repeated and concurrent decisions behave as for manual candidates;
      - `authenticated` still cannot execute the decision function directly.
   2. The existing catalog scan tests pass unchanged after the extraction; a unit test covers `evaluateDiscoveryFeeds` with a `web_search` input and `llm_reason`.
   3. Parser tests with the committed fixture and synthetic cases: valid output; unexpected record types, an incomplete response, invalid JSON, and two messages all fail; invalid sites are dropped.
   4. Action tests:
      - non-admin, `anon`, and claims or `is_admin()` errors return `not_found` before any reservation or fetch;
      - invalid topics; the lease (`scan_running`); `limit_reached` and `unavailable` with no fetch;
      - the exact outbound request body (instructions, topics, tool, and schema);
      - duplicate hosts are fetched once; `discoverManualSource` failures become run-level codes; known feeds become `already_known`;
      - nothing beyond status codes is logged.
   5. The live smoke check is done and recorded in the AI log: proposals, how many became candidates, failure codes, time, and token use.
2. **Task 2 — admin page and privacy**
   1. Component tests: the topic field and validation, the button states and remaining count, the result counts, the origin badge, the "Suggested by AI" text rendered as text, and HTTP(S)-only links.
   2. The privacy page includes the text above.
3. **Task 3 — docs**
   1. design.md §2.5 (web search use) and §3 (stage b implemented through spec 038) are updated; spec 027 task 4 is marked as replaced by spec 038; plan.md §7.1 marks the spec; the AI log entry follows AGENTS.md (the agent asks the user to confirm the model first).
4. **Every task:** `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; tasks touching the database also pass `pnpm test:integration` with 0 skipped.

## Tasks

- [x] 1. Usage kind, web approval, `evaluateDiscoveryFeeds`, parser, `searchWebForSources`, live smoke check (criterion 1).
- [x] 2. Admin page section and privacy text (criterion 2).
- [x] 3. Docs (criterion 3).

## Decisions

- A new short spec instead of reopening 027 task 4, because spec 036 changed how a website becomes a feed; 027's stage (b) design is kept where it still applies.
- The LLM only suggests websites; finding, fetching, validating, and scoring feeds is the deterministic code from specs 027 and 036.
- Web candidates are scored like catalog candidates, so the admin can compare them; approval works like manual candidates.
- Topics are typed by the admin and are the only data sent to OpenAI.
- The live smoke check comes before any UI, because the model and tool combination is the one real unknown.

## Open questions

- None.
