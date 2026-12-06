# Minimal Supabase CI stack (spec 004 task 10)

- **Date:** 2026-10-30
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6.1 Sol

## What the AI did

Investigated CI startup costs and actual Auth/PostgREST dependencies; excluded unused CI containers and disabled Storage/Realtime initialization, local SMTP, and Google OAuth through CI-only overrides; updated the workflow and documentation.

## What I decided, changed, or verified

Approved the minimal CLI stack. Actionlint, lint (two existing image warnings), typecheck, and 204 unit tests passed. All four integration suites passed on a fresh isolated four-service stack (32 tests, 0 skipped), using separate ports and direct Vitest invocation; removed its containers, volumes, and temporary files without touching existing development stacks. GitHub Actions timing comparison remains pending.
