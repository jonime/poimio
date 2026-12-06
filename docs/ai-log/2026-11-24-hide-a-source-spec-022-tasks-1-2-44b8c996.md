# Hide a source (spec 022, tasks 1–2)

- **Date:** 2026-11-24
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** MAI Code 2

## What the AI did

Added the owner-only `hidden_sources` table and idempotent hide RPC, filtered hidden sources before `get_feed` ranking while returning `source_id`, added verified hide/show actions, a Base UI card menu, mounted-card source masks with pending/Undo/focus handling, the Hidden sources preferences section, integration/component coverage, and the design/plan updates.

## What I decided, changed, or verified

Confirmed the model. A clean local reset applied both migrations. `pnpm lint`, `pnpm typecheck`, and 644 unit/component tests passed. Local integration passed 108 tests with 0 skipped. Browser checks at desktop and 390px verified keyboard menu open/navigation/Escape, focus after hide, source masking, Undo feedback state, and the preferences section with no horizontal overflow. Temporary browser users and fixtures were removed; no production database changes were made.
