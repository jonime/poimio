# Feature ideas, test cleanup, and onboarding spec (032)

- **Date:** 2026-12-04
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Claude Opus 5.5

## What the AI did

Reviewed the running app and proposed five additions; the user chose onboarding, "More like this", dark mode, cross-language search, and an interest map, in that order, plus a scripted Playwright demo video. Found and fixed four integration suites that leaked active test sources (source deleted before its items; error ignored), deleted 21 leftover local test sources, and drafted spec 032: a fixed 8-topic catalog with committed embeddings, an onboarding card on the cold-start feed that saves picks as `more` preferences without an LLM, a dismissal cookie, and a 7-of-10 manual check per topic.

## What I decided, changed, or verified

Four topic descriptions are reused from spec 021, which raised precision@10 for all four personas. The full local integration run still fails 16 feed tests on the imported production data, also without the fix; CI is unaffected. Test fix committed (`3ab938d`); spec remains Draft. The user confirmed the model. An independent review (rubber-duck subagent started on GPT-6.2 Sol) found 3 blocking and 4 other issues; the agent verified the 10-input embedding limit and the plain `feed_preferences.id` key, and applied all fixes: `has_positive_signal()` matching the scorer's eligibility, deterministic UUID v5 row IDs with conflict handling and re-reads, a topic review on a fresh import before the UI with a baseline and a "not evaluable" outcome, reuse of cached vectors with batches of at most 10, no extra refresh after saving, and a session-only dismissal cookie.
