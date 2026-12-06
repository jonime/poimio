# Guest homepage latency (spec 008)

- **Date:** 2026-11-06
- **Tool:** Codex desktop
- **Model:** GPT-6.1 Sol

## What the AI did

Moved anonymous preview reads to Vercel Runtime Cache, streamed the guest sign-in header ahead of the preview, and added duration-only auth and preview logs.

## What I decided, changed, or verified

Lint, typecheck, 350 unit tests, and the webpack production build passed. The streaming regression test held the preview pending while the sign-in button arrived. Turbopack could not fetch Google Fonts in the sandbox, and its network-enabled retry could not bind a worker port. Production cache reuse and first-card timing remain to be verified after deployment.
