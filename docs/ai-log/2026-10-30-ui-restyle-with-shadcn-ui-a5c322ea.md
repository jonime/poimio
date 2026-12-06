# UI restyle with shadcn/ui

- **Date:** 2026-10-30
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Claude Opus 5.5

## What the AI did

Added Tailwind CSS v4 and shadcn/ui (base-nova, Base UI, lucide), the official shadcn agent skill, MCP config, and UI rules in AGENTS.md; restyled login, feed, and liked pages with Card/Badge/Alert/Empty/Skeleton/toast, a shared header, fully clickable cards with a separate action footer, and a dev-only local sign-in dialog

## What I decided, changed, or verified

Approved shadcn and its dependencies; iterated on the sketch (dev sign-in moved to a corner dialog, muted page background, clickable cards). Lint (two existing image warnings), typecheck, and tests passed (193 passed, 29 skipped); checked login dialog and feed in the integrated browser
