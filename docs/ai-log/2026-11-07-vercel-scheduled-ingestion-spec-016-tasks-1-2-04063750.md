# Vercel scheduled ingestion (spec 016, tasks 1–2)

- **Date:** 2026-11-07
- **Tool:** Codex desktop
- **Model:** GPT-6.1 Sol

## What the AI did

Verified Schedules and Fluid Compute for Poimio, added the hourly private function, and used an expiring Supabase lease to prevent overlapping runs.

## What I decided, changed, or verified

Confirmed the production database target and approved the Vercel SDK. Lint, typecheck, the Vercel build, 389 unit tests, and 62 local integration tests passed. Production cutover follows review and commit.
