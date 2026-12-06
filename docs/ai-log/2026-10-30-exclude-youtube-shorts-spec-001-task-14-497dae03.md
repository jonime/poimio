# Exclude YouTube Shorts (spec 001 task 14)

- **Date:** 2026-10-30
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6.1 Sol

## What the AI did

Filtered explicit YouTube `/shorts/` URLs before insertion and embedding; added mixed-feed fixture and host-boundary regression tests; updated the ingestion spec.

## What I decided, changed, or verified

With user approval, verified the production environment matched the linked project and deleted 15 stored Shorts with no feedback rows; confirmed zero remained. Lint passed with two existing image warnings, typecheck passed, and unit tests passed (227 passed, 32 integration tests skipped by default). Watch-URL Shorts are not classified; scheduled ingestion requires the updated code.
