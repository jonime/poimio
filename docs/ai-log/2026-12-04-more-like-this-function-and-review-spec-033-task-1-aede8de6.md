# More like this function and review (spec 033, task 1)

- **Date:** 2026-12-04
- **Tool:** Codex
- **Model:** GPT-6.1 Terra

## What the AI did

Added the similarity RPC, integration tests, and fixed-anchor benchmark and review tooling. Imported the existing frozen snapshot into local Supabase and shifted its dates without changing the frozen files.

## What I decided, changed, or verified

The user confirmed the model and reviewed all 50 results in chat: 35 related (70%, pass), with 11 cross-language rows. Floor 0.20; the Finnish poverty anchor `eec58506-8c57-4585-b87b-f2cfe5740f07` has a related English result for the demo. The 30-day window benchmark had 3,282 candidates per anchor, warm median about 39 ms, warm p95 about 45 ms, and first call about 55 ms; the snapshot spans only about 14 days of volume. Lint, typecheck, and unit tests passed; the reset local database applied the migration and integration tests passed (164, 0 skipped).
