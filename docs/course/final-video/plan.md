# Final Video Plan

Target length: about 8 minutes; hard maximum: 10 minutes. Generate the narration first, then time each app recording and browser-made graphic to its voice clip. Record the deployed app at https://poimio.cc, with short explanatory graphics between demo scenes.

## Run of show

| Time | Segment | What to show |
| --- | --- | --- |
| 0:00–0:20 | Intro | Browser-rendered animated title: Finnish and English story cards assemble into the Poimio feed. Identify the prepared demo account and distinguish demo content from evaluation data. |
| 0:20–1:05 | Cold start | Show onboarding topics and the mixed Finnish/English feed. Point out that topic picks initialize preferences without an LLM call; pause on an AI-generated description. |
| 1:05–2:10 | Feedback loop | Like a relevant story, refresh, and show a recommendation explanation, including a cross-language match. Mark another item Not interested; distinguish Seen as neutral. Show an exploration item and its label. |
| 2:10–2:55 | Tune feed | Show a saved natural-language preference and its editable more/less direction. Briefly show the feed reflecting it; avoid depending on a live model call. |
| 2:55–3:40 | Find more | Show a same-story group and open More like this on a card, including a cross-language result if one is available. Optional (only if spec 035 passes its review gate): search one rehearsed query, e.g. "sähköautot", and point out English results; trim the More like this shot to keep the slot length. |
| 3:40–4:10 | Sources | Show a reviewed source description, hide that source, and show where to restore it. |
| 4:10–5:10 | Feature montage | Quick, clean cuts: open an item and find it in History; search Liked; switch dark mode; show the signed-out guest preview; show Account export and deletion controls without deleting the demo account. |
| 5:10–6:35 | Evaluation | Animate a clean browser-rendered comparison chart for production, average-vector, and nearest-liked. Explain the coverage trade-off and that scores use LLM proxy labels, not user satisfaction. |
| 6:35–7:15 | How it works | Animate the pipeline: feeds → bounded enrichment and embeddings → Supabase/pgvector → personalized ranking. Mention owner-only feedback and automated RLS tests. Optional (only if the interest map ships): a few seconds of the demo account's interest map as the embeddings step, shortening the animation to keep the slot length. |
| 7:15–7:50 | Lessons and close | Use a simple language-centering visual, then a typographic closing frame. Mention that multi-interest testing changed the selected ranking and real-user evaluation remains future work. End on the live app URL. |

## Browser-Graphics Experiment

- Build a small local scene page with HTML/CSS and inline SVG or Canvas; start without a new dependency. Make scenes addressable individually so Playwright can capture them deterministically.
- Generate and review narration clips first. Use each clip's measured duration to set its scene length, with short fixed transitions; leave the app-demo actions paced to the narration.
- Use browser graphics for the title, recommendation concept, evaluation chart, architecture pipeline, and language-centering visual. Use real evaluation values only on the evaluation scene; keep curated or synthetic articles in a local/demo database or browser fixture, never production, and never present them as evaluation evidence.
- Record at a fixed viewport with Playwright. Keep motion deterministic; use a controlled cursor path only for app interactions, not randomized behavior that could make captures flaky.

## Preparation

- [ ] Use a dedicated local/demo environment and account with no personal information; prepare its onboarding, likes, saved preference, History, hidden source, and feed state in advance. Do not seed synthetic content into production.
- [ ] Rehearse the exact refresh and feedback sequence; restore the demo account afterwards.
- [ ] Verify an AI-generated description, an exploration item, a same-story group, and a useful More like this result are available; skip or use isolated demo fixtures if live data does not support a scene.
- [ ] Prepare the guest preview, dark-mode transition, liked search, and Account page as separate short captures. Never confirm account deletion.
- [ ] Optional search shot: use the cross-language query verified in spec 035's review, rehearse it in the recording environment shortly before recording, and drop the shot if its results drift. Each attempt uses the demo account's daily search limit (30).
- [ ] Optional interest-map shot: include it only if the feature ships and the demo account's map shows clear, labeled clusters.
- [ ] Generate the narration and record clip durations before scheduling scenes.
- [ ] Prototype the title, evaluation chart, and pipeline as browser-rendered scenes; verify the evaluation graphic uses the frozen held-out results in `docs/design.md` §4.5 and labels them as proxy-label estimates.
- [ ] Keep synthetic/curated demo content separate from evaluation graphics; do not expose credentials, private user data, or admin-only screens.
- [ ] Record a timed rehearsal. Keep the final edit below 10 minutes, including title and transitions.