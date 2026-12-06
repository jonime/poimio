# Parallel Vercel build and CI gate

- **Date:** 2026-10-30
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6.1 Sol

## What the AI did

Removed the redundant CI database reset; moved main-branch builds to Vercel in parallel with CI, with exact-deployment promotion gated on checks, integration tests, and build success; added workflow cancellation and a stale-commit check; updated spec 004 and README.

## What I decided, changed, or verified

Approved the workflow change. YAML/gate assertions, shell syntax, diff checks, typecheck, and 229 unit tests passed; lint passed with two existing image warnings. Database integration tests and live deployment were not run in this session; staged deployment URLs should have Vercel deployment protection enabled.
