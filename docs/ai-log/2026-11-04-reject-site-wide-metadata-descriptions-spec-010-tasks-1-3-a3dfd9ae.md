# Reject site-wide metadata descriptions (spec 010 tasks 1–3)

- **Date:** 2026-11-04
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6 Luna

## What the AI did

Added exact-description rejection for known site-wide page metadata and a bounded backfill option to requeue matching completed items, clear stale embeddings, and re-enrich/re-embed them; added unit and local integration coverage.

## What I decided, changed, or verified

Lint, typecheck, and 343 unit tests passed; all 60 local integration tests passed with 0 skipped. No production writes were made; production rollout remains for the operator.
