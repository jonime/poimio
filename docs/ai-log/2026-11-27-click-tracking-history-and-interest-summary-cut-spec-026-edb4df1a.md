# Click tracking, History, and interest summary cut (spec 026)

- **Date:** 2026-11-27
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6 Luna

## What the AI did

Implemented `item_clicks` and click recording, clicks as an untuned 0.3-weight signal in the scorer and `get_feed` (opened items excluded and used as story references), and the paginated History page; implemented and checked the interest summary, then removed it with a forward migration (`20261128000100_remove_interest_summaries.sql`) and cleaned up the Tune feed and privacy pages.

## What I decided, changed, or verified

The summary check failed its 5-of-6 target: 2 of 5 completed cases were correct (judged with Qwen 3.8 27B via OpenRouter; the sixth timed out), with omitted or invented interests, so the user cut it. Click release shipped; results are in `evaluation/interest-summary/judge-failure.json`. The user confirmed the model.
