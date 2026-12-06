# Same-story filtering and grouping (spec 025)

- **Date:** 2026-11-27
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Gemini 4 Hydrogen

## What the AI did

Implemented the grouping walk, review edge selection, `pnpm eval:story-groups`, `get_feed` covered-story filter (300 refs, 30d, T=0.74) and per-page `duplicate_of` grouping, grouped feed cards with "Also covered by" links, unit/component/integration tests, and doc updates.

## What I decided, changed, or verified

Confirmed Gemini 4 Hydrogen. Snapshot check found 6 `fi-en@0.50` edges (<10 required), so cross-lingual grouping was disabled (`T_xl = null`). Unit tests (715), typecheck, and all 50 feed integration tests passed. On 1,000+ time-shifted snapshot items with 200 likes/200 dislikes, both `get_feed` and untouched `rank_items` hit the 8s local statement timeout due to `public.centered_similarity` in `rank_items`.
