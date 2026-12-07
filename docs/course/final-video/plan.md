# Final Video Plan

Target length: about 7–8 minutes; hard maximum: 10 minutes. Show what Poimio does, where AI helps, and how its recommendations were evaluated. Keep the explanation accessible and let the app demonstration carry the story. The timings are provisional: generate and review narration, then adjust the scene lengths to the clips and a paced rehearsal.

## Run of show

| Approx. time | Segment | What to show |
| --- | --- | --- |
| 0:00–0:20 | Intro | Brief title and feed. Introduce the problem and Poimio; identify the prepared demo and real, selected content. |
| 0:20–0:55 | Getting started | Select onboarding topics and show the mixed Finnish/English feed. Pause on a clearly marked AI-generated description. |
| 0:55–2:00 | Learning interests | Like a relevant story, refresh, and show a useful recommendation explanation, ideally connecting English and Finnish content. Briefly show Not interested and Seen. |
| 2:00–2:45 | Tune feed | Show a prepared natural-language request, its editable more/less preferences, and a relevant feed result if reproducible. Make clear the request was prepared. |
| 2:45–3:55 | Discover more | Search one rehearsed Finnish query (for example "sähköautot") and point out English results. Then show More like this, ideally across languages, and a same-story group if the selected content makes it clear. |
| 3:55–4:20 | Other features | Brief shots of the Sources page, grouped into Feeds and Videos with on/off switches, and one or two of History, guest preview, or dark mode. |
| 4:20–5:20 | Adding sources (admin) | Identify the admin view. Add a real feed in the Sources page's add-source dialog and approve it. Then, in Source discovery, show prepared topics for Search the web and the candidates that run found, with their scores and recent titles; approve one. Make clear the web search was run beforehand. |
| 5:20–6:10 | How AI helps | The demo account's interest map on the Liked page: liked items in groups named after topics, Finnish and English items side by side. Then a simple graphic: feeds → representations of meaning → personalized feed. Explain embeddings and the separate language-model uses in everyday language. |
| 6:10–7:00 | Evaluation | Simple graphic with the result and the relevance/interest-coverage trade-off. Explain that AI-generated labels are a proxy, not real-user satisfaction. |
| 7:00–7:30 | Lesson and close | Explain the cross-language lesson in plain language, mention real-user evaluation as future work, and end with the app URL. |

## Automated recording and demo content

- Record the **local app**, not the deployed app, with a script such as Playwright controlling the browser, capturing repeatable scene clips at a fixed viewport, and following a deterministic cursor path. Build and verify this recording workflow before relying on it; it does not exist just because it is described here. No manual screen recording should be necessary.
- Select a small, visually useful fixed set of **real articles and videos** from a read-only production export: include Finnish and English examples, recognizable sources, a good cross-language match, a marked AI-generated description, and useful related or same-story results where available. Review titles, descriptions, thumbnails, links, and the actual in-app behavior before selecting scenes. Do not invent articles or present prepared examples as random live recommendations.
- Reuse the existing evaluation snapshot export/import workflow where suitable, or prepare a separate demo snapshot with the fields and embeddings the local app needs. The existing import expects an empty local content database and language means; verify compatibility before using it. Do not overwrite the frozen evaluation dataset or its results. Keep a reproducible manifest of selected items and provenance, and keep exported content in an appropriate ignored local location.
- Confirm the environment target before any database operation. Production access is read-only and uses `.env.production.local` explicitly; all demo accounts, feedback, preferences, and other writes belong in local Supabase. Never seed production or copy production user data. Prepare a dedicated demo account without personal information.
- Make repeated captures start from a known local state: restore the same content and account feedback before each run, disable ingestion and other background changes during capture, and verify exact scene outcomes. Feed eligibility depends on publication windows, so plan a consistent local recording time or other explicit local-only approach; if dates are adjusted, disclose that the items are real and their demo dates were adjusted. Do not silently present adjusted dates as original publication dates.
- Prepare narration clips, then capture paced app actions and any short browser-rendered graphics to match. Assemble the clips and narration in a repeatable script or equivalent automated workflow. Re-run a timed rehearsal and inspect the resulting video, including action timing and legibility. Ask before adding any new dependency.
- Search and the add-source dialog make live calls (one OpenAI embedding; a fetch of the real feed). Rehearse the search query on the demo content and assert its results; choose a feed that is not already a demo source and assert the prefilled name and language. Search the web is never run during capture: run it once during preparation in the demo stack with fixed topics, review the suggested sites, and restore the resulting candidates on reset.
- The demo account is an admin only in the local demo stack. The interest map scene uses its own prepared likes (enough real demo items in a few clear topics, both languages) and, if useful, one saved "more" preference; it does not depend on the feedback scenes.
- Distinguish the curated demonstration from the separately frozen evaluation. Use only the actual held-out results in `docs/design.md` §4.5 in the evaluation graphic; the results measure the ranking scorer, not every behavior in the final feed.

## Preparation checklist

- [ ] Select and review a fixed set of real production content using read-only access; record its provenance and verify suitable cross-language and AI-feature examples.
- [ ] Prepare an isolated local database, demo account, and reproducible reset procedure; verify feed date windows and disable background changes during recording.
- [ ] Rehearse the scripted onboarding, feedback, preference, search, related-content, add-source, and interest map sequences; verify that each produces the result described in the narration.
- [ ] Run Search the web once with fixed topics in the demo stack, review the candidates, and add them to the reset state.
- [ ] Generate and review narration; create simple browser graphics and an evaluation chart with correctly labeled proxy results.
- [ ] Implement and run the automated browser capture and assembly workflow; inspect the full output and keep it under 10 minutes including transitions.
- [ ] Check that no credentials, personal data, admin screens other than the adding-sources scene (Sources dialog and Source discovery; no metrics), or misleading demo or evaluation claims appear in the video.
