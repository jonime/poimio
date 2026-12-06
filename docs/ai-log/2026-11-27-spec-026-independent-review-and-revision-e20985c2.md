# Spec 026 independent review and revision

- **Date:** 2026-11-27
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Claude Opus 5.5 (revision); GPT-6.2 Sol (review)

## What the AI did

A rubber-duck subagent on a different model reviewed the draft against the code and found 3 blocking and 6 other issues; the main agent verified the key claims and revised the spec.

## What I decided, changed, or verified

Fixes: `get_feed` becomes `STABLE` for one snapshot; clicks add only positive similarity, with per-method rules and hand-computed fixtures; one exact OpenAI payload (titles and labels only); live History pagination with limit+1 and ID dedupe; in-place History feedback states; browser smoke check; language-independent story filter restated; summary failure contract; reproducible persona check; clicks, History, and privacy text as one release unit. The user approved applying all fixes and confirmed the models. Spec remains Draft; documentation only.
