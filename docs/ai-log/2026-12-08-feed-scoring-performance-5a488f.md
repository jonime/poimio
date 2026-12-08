# Feed scoring and placement performance

- **Date:** 2026-12-08
- **Task:** [Spec 026, task 8](../specs/026-interest-summary-clicks.md#tasks) — feed scoring and placement performance follow-up
- **Tool:** Codex
- **Model:** GPT-6.2 Sol, confirmed by the user

## What the AI did

Matched a live Feed navigation with read-only database statistics: `get_feed` took 404 ms of a 608 ms server response. Added a forward migration that prepares comparison vectors once and avoids rescanning the full ranking for ordinary card placement. On a local fixture with 3,264 recent items, median first-page query time fell from 72.0 to 49.5 ms for cold start and from 4,443.4 to 202.6 ms for the personalized profile. Both profiles returned identical ordered first- and second-page rows before and after. Verified the signed-in local feed, lint, typecheck, 1,000 unit tests, and 181 integration tests with none skipped on a clean local Supabase stack. The migration was not applied to production.

## What the human decided, changed, or verified

The user reported that navigation felt snappier after moving Vercel functions to Dublin, requested further improvements to the feed, shared the local and production browser tabs for verification, and confirmed the model. Production performance after the migration remains to be measured.
