# Ranking tuning search and default (spec 020, tasks 3–4)

- **Date:** 2026-11-20
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Claude Sonnet 5.5

## What the AI did

Re-imported the snapshot and ran `pnpm eval:tune` (stage 1: 16 models, stage 2: 32 configurations, validation window only); applied the selector's result as the default in the private scorer, public wrapper, and `get_feed` with a migration and integration tests; recorded the stage tables in design.md §2.1.

## What I decided, changed, or verified

Confirmed the model. Winner by the committed rule: `blend` α 0.5, centered, λ 0.5, recency 0 (objective 0.8253 vs baseline 0.7522; coverage 0.650 vs 0.625). Limitations: validation numbers are optimistic because the window chose the winner, labels are LLM proxies, and persona results are correlated. Lint, typecheck, unit tests, and 75 integration tests (0 skipped) passed.
