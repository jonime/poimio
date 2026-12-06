# Exploration and diversity search and default (spec 007, tasks 1–4)

- **Date:** 2026-11-20
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** MAI Code 2

## What the AI did

Added SQL MMR, fixed exploration positions 5/15/25, `exploring` feed reasons, dedicated rule/selector tooling, replay flags, freeze treatment provenance, and integration tests; re-imported 3,283 snapshot items and ran the committed validation-only diversity rule.

## What I decided, changed, or verified

The grid was μ 0 / 0.1 / 0.2 / 0.3 / 0.5: objective 0.8253 / 0.8130 / 0.7918 / 0.7598 / 0.6417; coverage 0.6500 / 0.6708 / 0.7292 / 0.8042 / 0.7750; EN→FI 0.3575 / 0.3573 / 0.3473 / 0.3340 / 0.2753; FI→EN 0.7324 / 0.6800 / 0.6377 / 0.5902 / 0.5041. No positive μ was eligible, so μ=0 remained and MMR stayed off. With exploration on over 480 runs, objective changed by -0.003958 and distinct sources by +0.28125; slot fill was 91.67% and hit rate 70.23% (309/440). With 200 likes and 200 dislikes, local `get_feed` medians were 69.81 ms off and 69.96 ms on (1.00×; 10 calls each). The latest-200-liked-source limitation is documented. After local ingestion, the user reviewed about ten personal exploration items and found them useful, not irrelevant or repetitive. Two composite-persona top-10 lists were not manually reviewed; the selected μ=0 means MMR is off and creates no before/after ranking difference. Validation numbers are optimistic; labels are LLM proxies and persona results are correlated. Lint, typecheck, 598 unit tests, and 81 integration tests passed.
