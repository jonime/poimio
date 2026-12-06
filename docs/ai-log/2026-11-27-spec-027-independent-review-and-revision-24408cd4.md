# Spec 027 independent review and revision

- **Date:** 2026-11-27
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Claude Opus 5.5

## What the AI did

A rubber-duck subagent started on GPT-6.2 Sol reviewed the draft against the code and found 4 blocking and 6 other issues; the main agent verified the key claims (fetch-time date fallback, message-only Responses parser, 1,000-row cap, task 15 transport already merged) and rewrote the spec.

## What I decided, changed, or verified

Fixes: 3-user minimum with coarse stored relevance and bucketed topic counts; transactional `decide_source_candidate`; ingestion-equivalent filtering and feed-dated recency; scan lease, batches, and 240 s deadline; scoring windows, self-match exclusion, and tie rule; web-search parser and autodiscovery through `fetchPublicUrl`; explicit admin grants and fail-closed checks; small-batch rollout; release A separate from stage (b). The user approved all fixes, typed topics as a fallback, and confirmed the model. Open question: admin-likes relevance while the app has fewer than 3 users. Spec remains Draft; documentation only.
