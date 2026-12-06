# Guest feed preview plan revision (spec 008)

- **Date:** 2026-11-03
- **Tool:** Codex desktop
- **Model:** GPT-6.1 Sol

## What the AI did

Revised the draft to use direct public metadata reads through the existing Supabase Data API, with column grants, RLS, a cached anonymous reader, and one home route for guests and verified users.

## What I decided, changed, or verified

Replaced the snapshot table, publisher, and ingestion changes with direct reads at the user request. Documented the exact public row/column boundary, broader direct API access, security regression tests, and cache separation. Planning only; no application or database changes.
