# Restrict direct ranking RPC (spec 006 task 9, alert #6)

- **Date:** 2026-11-10
- **Tool:** Codex desktop
- **Model:** GPT-6.1 Sol

## What the AI did

Moved the existing scorer to a private schema. Kept personalized feeds on the same scorer and restricted the public evaluation RPC to the service role.

## What I decided, changed, or verified

Applied the migration history from scratch on disposable Supabase. Lint, typecheck, 428 unit tests, and 64 integration tests passed with zero skipped in the integration suite. Verified local grants and API schema exposure. Hosted checks and alert updates follow review and merge.
