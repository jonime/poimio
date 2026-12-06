# Supabase slim-image CI PR experiment (spec 004 task 12)

- **Date:** 2026-11-02
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6 Luna

## What the AI did

Enabled `SUPABASE_USE_SLIM_IMAGES=1` only for CI integration and compared two PR runs against two standard-image main runs.

## What I decided, changed, or verified

PR #4 runs 41429183024 attempts 1 and 2 passed all 43 integration tests with 0 skipped. Slim Postgres/Auth/PostgREST images were selected; Kong remained upstream. Startup medians were 32s slim versus 45.5s standard, and integration-job medians were 48s versus 72.5s. Two samples are promising but still noisy; left the PR as draft for human review.
