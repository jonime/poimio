# 039 — Final video tooling

**Status:** Draft  
**Milestone:** Final  
**Update (7 Dec 2026):** The interest map was removed; its earlier rehearsal notes below are historical. The AI segment is a graphic only (no interest map or liked-items shot).

**Depends on:** 006 (snapshot workflow, reused as a pattern), 032, 033, 021, 025, 035 (search), 036 (source management), 038 (web source discovery)
**Estimate:** 16 h

## Goal

Produce the final video from scripts: a fixed set of real content imported into an isolated local database, app scenes captured with Playwright, OpenAI narration, and ffmpeg assembly, so any scene can be re-run and re-assembled.

## Context

[course/final-video/plan.md](../course/final-video/plan.md) and [script.md](../course/final-video/script.md) define the scenes and rules. [plan.md](../plan.md) week 7. The evaluation snapshot scripts (`scripts/export-evaluation-snapshot.mts`, `scripts/import-evaluation-snapshot.mts`) are the reference for read-only production export and local import; they are not reused directly because the import expects an empty database and a frozen date range.

## In scope

- A read-only candidate finder over production (`pnpm demo:candidates`, done) writing an ignored report in `demo/`.
- A committed selection manifest at `docs/course/final-video/manifest.json` (IDs, URLs, roles, provenance only); exported content stays in the ignored `demo/` directory.
- Its own export of the selected items plus a balanced filler set, and an importer into **local** Supabase only.
- A reset command that restores the same content, demo account, feedback, and preferences before each capture.
- Playwright capture of scripted scenes at a fixed viewport with a deterministic cursor path.
- Narration clips with OpenAI TTS (plain `fetch`), cached by text hash, with measured durations.
- Browser-rendered graphics (title, how-AI-helps, evaluation chart, close).
- ffmpeg assembly of clips and narration into one video.

## Out of scope

- Recording the deployed app; copying production user data; seeding production.
- Changing the frozen evaluation dataset, snapshot files, or results.
- Changes to app behavior to make the demo work; if a scene does not reproduce, adjust the scene or the selection.

## Design notes

- **Selection.** About 20 hero items (cross-language like → recommendation, English and Finnish same-story groups, AI-description examples, a Not interested item, a Seen video, EV/motorsport tuning items, videos) plus about 80 filler items balanced across sources and languages. The proposal was reviewed against `demo/candidates.md`; the manifest records full item IDs, URLs, source, role, and selection date. Obituaries and crime stories are excluded.
- **Environment.** Export reads production through `--env-file=.env.production.local` with the same URL guard as `eval:export`. The video uses a **separate local Supabase stack** (`pnpm demo:stack start|stop`, project `poimio-demo`, ports shifted by 1100: API 55421), generated under the ignored `demo/stack/` from `supabase/config.toml`, so the dev database is never touched. Its credentials go to the ignored `.env.demo.local`; the app runs with `pnpm demo:dev` on port 3002. Reset refuses any URL except the demo API on port 55421. No credentials are printed.
- **Importer (`pnpm demo:reset`).** In the demo stack only: deletes all users, items, sources, and language means, then inserts the exported sources, items with embeddings, and means, and creates the demo user. It does not use the evaluation snapshot directory.
- **Dates.** Articles are eligible for 7 days and videos for 30. The importer shifts `published_at` by one constant offset, preserving order and relative ages, so the newest selected item is recent when the reset runs. The video states that the items are real and their dates were adjusted for the demo; the offset is written to the ignored `demo/state.json` on each reset. The newest item is always made one hour old, so relative ages are identical across runs.
- **Determinism.** Ingestion and scheduled jobs are not run during capture. Each scene starts from a reset; checks assert the exact outcome the narration describes.
- **Scenes added on 6 Dec 2026.** Search uses one rehearsed cross-language query on the demo content (one embedding call per run; reset clears usage). The add-source dialog fetches one real feed that is not a demo source. Search the web is run once during preparation with fixed topics; its reviewed candidates are restored by reset, and capture never runs a web search. Prepared fixture likes support source-discovery scoring and the liked-items scene.
- **Demo account.** A dedicated local user without personal data, created with the Supabase admin API and made an admin in the demo stack only; capture signs in as described under Decisions. Feedback and preferences come from scripted app actions or fixture rows, never from production.
- **Theme.** The video uses the light theme. Capture sets Playwright `colorScheme: "light"` and `localStorage["poimio-theme"] = "light"` through an init script, so no app change is needed, and the browser graphics use the same light palette.
- **Narration.** English only; one clip per scene; `gpt-4o-mini-tts` unless unavailable; clip durations drive scene timing.
- **Dependencies.** `playwright` and `@humanjs/playwright` (approved 6 Dec; seeded, deterministic cursor, typing and scrolling, typos off) are dev dependencies; ffmpeg is a system tool. The transitive `ffmpeg-static` build script is not approved; assembly uses system ffmpeg.

## Acceptance criteria

1. `pnpm demo:candidates` reads production only and writes `demo/candidates.md` (done).
2. The manifest lists every selected item with full ID, URL, source, and role; a test checks its shape and that roles required by the script are all present.
3. The reset command run twice yields identical content, account, feedback, and preferences, and exits with an error if the Supabase URL is not local.
4. Each scripted scene in the script (onboarding, like and recommendation, Not interested/Seen, tuning, search, More like this, same-story group, add source, web-search candidates, liked items) produces the outcome its narration states, verified by an assertion.
5. Capture produces the same scene clips from a clean reset at a fixed viewport; cursor paths are deterministic.
6. Narration clips regenerate only when their text changes; durations are recorded.
7. One command assembles the final video from clips and narration; the output is under 10 minutes and was inspected for legibility and timing. It also writes an SRT caption file and a plain-text transcript, generated from the narration script (not speech recognition), in the ignored `demo/out/`.
8. The video shows no credentials, personal data, admin screens other than the Sources add-source dialog and Source discovery, or evaluation claims beyond design §4.5.
9. `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass.

## Tasks

- [x] 1. Candidate finder over production (read-only) and reviewed proposal.
- [x] 2. Selection manifest with full IDs and provenance; export of selected and filler items.
- [x] 3. Isolated demo Supabase stack, importer and reset command (stack-only guard, date offset, demo account). Fixed feedback is seeded by the scene steps in task 4.
- [x] 4. Rehearsal checks (`pnpm demo:rehearse`, 13 scenes, all pass) that each scripted scene produces the narrated result. Includes the 6 Dec additions: demo admin role, search query, add-source feed, prepared web-search candidates and interest map likes restored by reset, and their manifest roles.
- [x] 5. Narration generation with cache and measured durations (`pnpm demo:narrate`; clips in ignored `demo/narration/`, voice `marin`).
- [x] 6. Playwright capture with fixed viewport and cursor (`pnpm demo:capture`, native recording at 1280×720 upscaled to 1080p), narration split into per-action cues (`say()` records cue times in `demo/capture/<scene>.cues.json`), and `pnpm demo:preview` for narrated review clips. The interest map is dropped from the video.
- [x] 7. Browser graphics and evaluation chart (`pnpm demo:graphics`; HTML in `docs/course/final-video/graphics/`, driven by the same narration cues). The chart uses only the held-out test results in design §4.5.
- [x] 8. ffmpeg assembly (`pnpm demo:assemble` writes `demo/out/poimio-demo.mp4`, 4.6 min, plus `poimio-demo.srt` and `poimio-demo.txt` with YouTube chapters; silent stretches are sped up and audio is loudness-normalised). ffmpeg assembly, full-output inspection, and the final content check. The assembly also writes an SRT caption file and a plain-text transcript from the narration text and final timeline, for the YouTube upload.

## Decisions

- The importer is separate from the evaluation snapshot importer.
- Narration uses OpenAI TTS.
- Hero content proposal approved; exact Jensen Huang / Alice Huang liked story to be fixed in the manifest.
- Capture authenticates without changing the app: a hidden setup step signs in the local demo user with the existing local password form and saves Playwright `storageState`; the recorded run starts logged out, clicks the real "Sign in with Google" button, and a `page.route` on `**/auth/v1/authorize**` adds the saved cookies and redirects to `/`. The Google consent screen is not shown, and the video says the account is prepared.
- Rehearsal findings (6 Dec, RPC level): liking the BBC Jensen Huang story ranks the two Finnish IS items 3rd and 4th with reason "similar", so the cross-language scene holds; the 30-day More like this on the IS item returns the Engadget, BBC and Finnish IS items. Search "sähköautot" returns one Finnish and one English result (`electric cars` returns 8 mixed). The Finnish Yle/IS pair and the BBC/Engadget pair are not grouped as same-story (centered cosine below 0.74), so the same-story scene uses the TechCrunch / The Verge / BleepingComputer cryptography group, which groups in the cold feed; `same-story-fi` is no longer a required role. Reset makes the demo user an admin. Still to rehearse in the UI: onboarding, tuning, add-source, Search the web and its restored candidates, and the interest map likes.
- UI rehearsal (6 Dec): the liked story is now the BBC Alice Huang article (the other BBC story is not in the cold feed; liking it re-ranks Engadget, IS and Ars Technica items to the top with "Similar to ..., which you liked"). Tuning "More electric cars, less motorsport" saves Electric cars (more) and Motorsport (less) and shows "Matches your preference: Electric cars". The add-source dialog for `https://xkcd.com/atom.xml` prefills "xkcd.com" and English, and approval adds it. Search the web with "Finnish technology news, science podcasts" found one good candidate (ETN) and two failed podcast feeds (`feed_too_large`), and all were `not_scored` because relevance needs the admin's likes. So the web-search preparation must run after fixture likes exist, with topics that return normal news feeds; candidates are then exported and restored by reset. Because fixture likes would change the early feed scenes, reset gets a `--with-likes` profile (manifest `mapLikes`, nine items: four electric-car items, four Nvidia hearing items in both languages, one mobile OS item) used by the discovery and interest map scenes only; `pnpm demo:save-discovery` stores the web-search candidates and run, and `reset --with-likes` restores them. A second Search the web run ("Finnish technology news, space news") gave ETN.fi (relevance high, 65% match) and NASA (low, 0% match, 50% duplicate); the model's response sometimes fails the app's strict parser ("Web search is unavailable"), so preparation may need a retry. Reset now also clears source candidates and discovery runs. The interest map shows three groups, but names are truncated item titles ("Jesse Haapalan pajalle saapui yli 800 00"); `pnpm demo:save-preferences` now stores the tuned preferences (Electric cars more, Motorsport less) and `reset --with-likes` restores them. Group names stay truncated item titles, but Electric cars appears as a star ("your saved interests") on the map, which is what the scene can show.
- `pnpm demo:stack start` applies pending migrations with `--include-all`.

## Open questions

- Whether the PKCE verifier cookie set by the click interferes with the intercepted redirect; verify in task 6.
