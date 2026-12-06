# Vercel ingestion production cutover (spec 016)

- **Date:** 2026-11-07
- **Tool:** Codex desktop
- **Model:** GPT-6.1 Sol

## What the AI did

Verified the production lease and scoped the ingestion keys to Production. Diagnosed the first manual failure, configured Vercel's Node.js runtime to load the ES modules used by jsdom, and redeployed through CI. Prepared the manual-only GitHub fallback.

## What I decided, changed, or verified

Confirmed the model. The manual and automatic Vercel runs each advanced timestamps for 17 production sources. GitHub ingestion was paused during verification.
