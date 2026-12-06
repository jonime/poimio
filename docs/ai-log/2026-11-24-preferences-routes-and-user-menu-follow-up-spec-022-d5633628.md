# Preferences routes and user menu follow-up (spec 022)

- **Date:** 2026-11-24
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** MAI Code 2

## What the AI did

Split feed tuning and hidden sources into `/preferences/tune` and `/preferences/hidden-sources`; replaced the header identity/sign-out controls with an accessible user menu; updated route-aware cache invalidation, proxy recognition, tests, and documentation; added menu icon-label spacing.

## What I decided, changed, or verified

Confirmed the model. Lint, typecheck, and 652 unit/component tests passed. Browser checks verified the user menu, both destination pages, logout item, keyboard use, and responsive layout; the live Hidden sources menu item rendered with an 8px icon-label gap.
