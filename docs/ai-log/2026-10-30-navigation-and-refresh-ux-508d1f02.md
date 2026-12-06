# Navigation and refresh UX

- **Date:** 2026-10-30
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Claude Opus 5.5

## What the AI did

Diagnosed the blank flash between Feed and Liked (root loading boundary replaced the whole page, including per-page headers); moved signed-in pages into an `(app)` route group with a persistent header layout and pathname-based nav; made **Refresh feed** a `router.refresh()` transition with a GET-form fallback and list remount

## What I decided, changed, or verified

Verified in the browser that the header persists, no empty frames occur during navigation, and refresh makes no document request; lint (two existing image warnings), typecheck, build, and tests passed (194 passed, 29 skipped)
