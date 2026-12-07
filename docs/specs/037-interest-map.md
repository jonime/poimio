# 037 — Interest map

**Status: Removed on 7 Dec 2026 at the user’s request.** The original implementation and decisions below are retained as history.

- [x] 4. Remove the map UI, calculation, action, tests, evaluation script and unused dependency; keep the liked list and shared demo fixtures, and update the current design and demo materials.

**Status:** Done
**Milestone:** Final (week 7)  
**Depends on:** 032 (onboarding topic catalog with embeddings), 021 (`feed_preferences`), 020 (latest 200 eligible likes), 034 (theme tokens)  
**Estimate:** 6 h implementation, plus about 1 h for the check

## Goal

Show a signed-in user a map of their interests: every liked item is a dot, items with similar meaning sit close together in either language, and groups are named after the closest onboarding topic. Saved `more` preferences appear as labeled stars. It makes the recommender's embeddings visible and explains why the feed looks the way it does. No LLM; nothing is stored.

## Context

- Signals: the scorer uses the latest 200 eligible likes; eligibility and centering as in [design.md §2.1](../design.md#21-interest-scoring-nearest-liked-item) and `has_positive_signal()` (spec 032). A preference's average vector is the mean of its eligible centered vectors (spec 021).
- Topic catalog: `lib/onboarding-topics.json` (8 approved topics, Finnish and English embeddings, server-only through `lib/onboarding-topics.ts`).
- Authenticated users can select `content_items` including `embedding` and `embedding_language_means` (shared tables); `feed_preferences` is owner-only.
- Liked page: `app/(app)/liked/` (server-loaded list with client search).
- Theme: `--chart-1` … `--chart-5` exist in `app/globals.css` but are grayscale and unused.
- Evaluation data for the check: frozen snapshot and labels (`evaluation/snapshot/`, Qwen labels), personas in `evaluation/personas.json`; snapshot validation in `scripts/evaluation-crosslingual.mts`.
- New dependency: `umap-js` 1.4.0 (MIT, PAIR-code; one dependency, `ml-levenberg-marquardt`), approved by the user on 6 Dec 2026 when choosing UMAP over PCA. Its `random` option takes a seeded generator, so layouts are repeatable.

## In scope

- `lib/interest-map.ts`: a pure, server-only function that turns vectors into 2D points, groups, and labels.
- A **Map** view on the Liked page, next to the existing list.
- Five distinct chart colors in the theme.
- `pnpm interest-map:check`: a persona-based check on the frozen snapshot that also chooses the topic-label threshold.

## Out of scope

- "Not interested" items, clicks, or Seen items on the map.
- Storing or caching maps; maps of other users or aggregate maps.
- Zoom, pan, filtering, or editing preferences from the map.
- An LLM-written group name.
- Changes to ranking.

## Design notes

**`buildInterestMap(input)`** (`lib/interest-map.ts`, `server-only`)

- **Input:** the liked items (ID, title, URL, source, language, centered and normalized vector), the `more` preferences (ID, label, centered and normalized average vector), and the topic vectors.
- **Fewer than 5 likes:** return an empty map; the page asks the user to like at least 5 items.
- **Order:** inputs are sorted by ID, so the same likes always give the same map.
- **Layout:** UMAP over likes and preferences together, using `umap-js`:
  - `nComponents: 2`;
  - `nNeighbors: min(15, n − 1)`;
  - `minDist: 0.1`;
  - cosine distance;
  - `random` from a seeded generator (mulberry32, fixed seed).
  Output coordinates are scaled to [0, 1] with a small margin.
- **Groups:** spherical k-means on the likes' 512-dimension vectors (not on the 2D layout), k-means++ initialization with the same seeded generator, at most 50 iterations.
  - k is chosen from 2 to min(5, n − 1) by the highest mean silhouette (cosine distance); ties go to the smaller k.
  - If no k reaches a silhouette of 0.10, there is a single group.
  - Preferences are not grouped.
- **Names:** a group's centroid is the normalized mean of its vectors. A topic's vector is the normalized mean of its centered Finnish and English vectors.
  - Each group independently uses its closest topic if its cosine is at least $T$. A second topic is included, separated by ` · `, if its cosine is also at least $T$ and within 0.10 of the closest topic. A topic may label more than one group. Break cosine ties by topic ID.
  - Any other group is named after its most typical title (the one closest to the centroid), cut to 40 characters.
  - $T$ is a constant chosen by the check.
- **Output:**
  - points (ID, `x`, `y`, kind `like` or `preference`, group index for likes, title or label, URL, source, language);
  - groups (index, label, `label_source` `topic` or `title`, size, color index 1–5).
  No vectors leave the function.

**`loadInterestMap()`** (server action)

1. Verify the user with `getClaims()`.
2. With the user's client, read:
   - the latest 200 eligible likes (ordered by `feedback.updated_at desc, item_id`), with title, URL, source name, language, embedding, and model;
   - the caller's eligible `more` preferences;
   - the language means.
   Reads are paged under the 1,000-row limit.
3. Center and normalize in TypeScript with the same rules as the scorer, then call `buildInterestMap` with the topic catalog. Return the result, or `not_enough_likes`. Errors return a generic failure; nothing is logged beyond status codes.
- Computed per request when the Map view is opened; nothing is stored.

**Map view** (Liked page)

- A `ToggleGroup` with **List** and **Map** above the Liked content. List is the default and unchanged; the Map is loaded on first selection, with a skeleton, an error with **Try again**, and the empty state "Like at least 5 items to see your map."
- **The map:**
  - a responsive SVG (square `viewBox`, full width, at most 640 px tall) on a `Card`;
  - liked items are dots filled with `var(--chart-n)` for their group; Finnish items have an outline ring, and the legend explains it;
  - preferences are small stars with their label next to them;
  - each group's label is placed at the median of its points, with a background halo so it stays readable;
  - dots have a `<title>` with the item title for hover, and clicking a dot opens the item in a new tab (HTTP(S) only).
  - The SVG has `role="img"` and an `aria-label` such as "Map of 84 liked items in 4 groups".
- **Accessible list:** below the map, a legend lists the groups (color, label, size). Each group can be expanded into its item links, which are the keyboard path to the items; the dots themselves are not tab stops.
- **Caption:** "Each dot is an item you liked. Items close together are similar in meaning, in Finnish or English. Groups are named after one or two close topics. Distances are approximate."
- Opens from the map are not recorded (as in specs 033 and 035).

**Theme**

- `--chart-1` … `--chart-5` get five distinct hues in light and dark mode. Each needs at least 3:1 contrast against the card background (WCAG non-text contrast) and must stay distinguishable for common color-vision deficiencies. The outline ring and labels do not depend on color alone.

**Check** (`pnpm interest-map:check`, task 1, before the UI)

- Refuses CI. It reads only the frozen snapshot and labels, validated as in `scripts/evaluation-crosslingual.mts`, and runs `buildInterestMap` directly (no database, no OpenAI).
- **Cases:**
  - the 4 single personas, with likes = their relevant items in the feedback window ordered by `published_at desc, id`, at most 50 each;
  - 2 composites, ai-software + finnish-sports and cars-engineering + science-space, alternating the two members' items, 50 in total.
- **Persona topics:** ai-software → AI and software, cars-engineering → Cars and machines, science-space → Science and space, finnish-sports → Finnish sports.
- For $T \in \{0.20, 0.25, 0.30\}$ it records groups, sizes, labels, and pair cosines in `evaluation/interest-map/summary.json` (committed, no titles). It also writes one SVG preview per case to `evaluation/interest-map/previews/` (gitignored).
- **Rule:** the highest $T$ for which:
  - in at least 3 of 4 single personas, the largest group includes the persona's topic;
  - in both composites, both member topics appear as labels.
  If no $T$ qualifies, stop and discuss.
- **Visual check:** the user looks at the six previews at the chosen $T$; at least 5 of 6 must show readable, separated groups. Otherwise stop and discuss.
- **Timing:** the check also times `buildInterestMap` on 200 likes plus 20 preferences (taken from the snapshot), 5 runs. The median must be under 1.5 s. If it is not, set `nEpochs` to 200 and measure again; if it is still too slow, stop and discuss.

**Privacy**

- No new data or third parties: the map is computed on request from the user's own likes and preferences, and nothing is stored or sent outside Poimio. The privacy page needs no change.

## Acceptance criteria

1. **Task 1 — map function, dependency, and check**
   1. `umap-js` is added as a dependency.
   2. Unit tests with synthetic vectors:
      - fewer than 5 likes → empty; the same input in a different order gives the same output;
      - well-separated groups get the right k, and noise below the silhouette floor gives one group;
      - k never exceeds 5 or n − 1;
      - topic labels can repeat across groups; a second close match is included only within 0.10 and above $T$; unmatched groups fall back to a typical title cut at 40 characters;
      - preferences appear as points but are not grouped; coordinates are within [0, 1];
      - the output contains no vectors.
   3. `pnpm interest-map:check` runs; $T$, the group results per case, the visual verdicts, and the timing are recorded in `summary.json` and the AI log.
2. **Task 2 — action and Map view**
   1. Action tests: no claims → no reads; the 200-like limit and order; eligibility rules (stale model, missing mean, incomplete enrichment excluded); `less` preferences excluded; `not_enough_likes`; errors return a generic failure; only the user's client is used.
   2. Component tests:
      - List stays the default and unchanged, and Map loads only when selected;
      - the skeleton, error with retry, and empty states;
      - dots, stars, the Finnish outline, group labels, and `<title>`s; HTTP(S)-only links;
      - the SVG's `aria-label`; the legend with expandable groups as the keyboard path;
      - no click recording.
   3. Browser check in light and dark mode at desktop and 320 px width, with screenshots in the AI log; the chart colors meet the contrast target.
3. **Task 3 — docs**
   1. design.md gets a new §2.8 (interest map: UMAP, k-means, topic labels, $T$) after §2.7, and §7 (Liked page Map view) are updated; plan.md §7.1 marks the spec; the AI log entry follows AGENTS.md (the agent asks the user to confirm the model first).
4. **Every task:** `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; tasks touching the database also pass `pnpm test:integration` with 0 skipped.

## Tasks

- [x] 1. `buildInterestMap`, `umap-js`, unit tests, `pnpm interest-map:check`, $T$ and timing (criterion 1).
- [x] 2. `loadInterestMap`, chart colors, Map view on the Liked page, browser check (criterion 2).
- [x] 3. Docs (criterion 3).

## Decisions

- UMAP for the layout, chosen by the user over PCA for clearer separation; it is seeded and its inputs sorted, so a map does not jump between visits.
- Groups are found in the full 512-dimension space and only drawn in 2D, because UMAP distances are approximate.
- Groups are named after one or two close onboarding topics, whose embeddings are already committed and reviewed, so naming needs no LLM; unmatched groups fall back to a real liked title. The 0.10 margin was chosen after the original single-topic rule failed the persona check, so the resulting check is exploratory rather than independent validation.
- Likes and `more` preferences are on the map; "Not interested" items are not, because the map shows interests.
- The map lives on the Liked page and is computed only when opened, so the list stays as fast as before.
- The persona check uses the frozen snapshot and needs no database or API call.
- The chart tokens get real colors because they were grayscale and unused.

## Open questions

- None.
