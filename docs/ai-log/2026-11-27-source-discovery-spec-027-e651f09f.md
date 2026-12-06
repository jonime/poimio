# Source discovery spec (027)

- **Date:** 2026-11-27
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Claude Opus 5.5

## What the AI did

Reviewed the roadmap, catalog, source seed, fetch and ingestion helpers, Vercel limits, and spec 026 interfaces; drafted spec 027 with an `admins` table, an admin-only `/admin/sources` page, a catalog scan and an LLM web search (stage b) that validate and score candidates in memory, relative relevance against aggregated likes, duplicate share, and approve/reject into the shared pool.

## What I decided, changed, or verified

The user chose both stages, an admin page with an admins table, scan buttons, aggregated likes, and interest summary topics for web search; per-user suggestions were left out after discussion. Stage (b) waits for spec 001 task 15. Noted that spec 026 still awaits the manual summary review. Spec remains Draft; documentation only.
