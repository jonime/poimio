# RLS tests (spec 001 task 9)

- **Date:** 2026-10-28
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6 Luna

## What the AI did

Added opt-in integration coverage for authenticated reads, anonymous read denial, and authenticated insert/update/delete denial on both shared tables; creates and removes a throwaway user and fixture rows

## What I decided, changed, or verified

Verified all 5 RLS cases against local Supabase; `pnpm lint`, `pnpm typecheck`, and `pnpm test` passed (62 passed, 11 integration tests skipped)
