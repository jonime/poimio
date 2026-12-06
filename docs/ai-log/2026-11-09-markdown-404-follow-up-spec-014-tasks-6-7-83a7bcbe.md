# Markdown 404 follow-up (spec 014 tasks 6–7)

- **Date:** 2026-11-09
- **Tool:** Codex desktop
- **Model:** GPT-6.1 Sol

## What the AI did

Restored Markdown 404s in the proxy, kept typed-route validation and session refresh scope, and added filesystem and homepage identity regression tests.

## What I decided, changed, or verified

Lint, typecheck, 428 unit tests, the webpack production build, and local HTTP checks passed. The environment blocked the default Turbopack build. Search Console confirmed that Google indexed the canonical www homepage using an older crawl. Live HTTP and API checks and a fresh Is Agentic scan remain pending after release.
