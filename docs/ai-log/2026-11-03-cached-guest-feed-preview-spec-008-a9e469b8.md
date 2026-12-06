# Cached guest feed preview (spec 008)

- **Date:** 2026-11-03
- **Tool:** Codex desktop
- **Model:** GPT-6.1 Sol

## What the AI did

Implemented anonymous metadata column grants/RLS, a cookie-free cached preview reader, deterministic language/source selection, shared static cards, and one guest/authenticated home route; added access and React interaction regression tests.

## What I decided, changed, or verified

User approved the public-content boundary, local reset, read-only production metadata copy, and landing layout. Fresh local migrations, lint/typecheck/build, 331 unit tests, and all 58 local integration tests (0 skipped) passed. Desktop/375px browser checks and production-mode cache/query-counter checks verified guest reuse, two-user separation, and refresh after an isolated 1,801-second clock advance. Removed disposable local test accounts; retained local sample articles. No production writes/deployment, new dependencies, or implementation commit.
