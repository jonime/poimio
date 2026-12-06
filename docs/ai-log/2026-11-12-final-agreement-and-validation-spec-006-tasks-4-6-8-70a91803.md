# Final agreement and validation (spec 006 tasks 4, 6, 8)

- **Date:** 2026-11-12
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6.1 Terra

## What the AI did

Labeled 13,132 persona-item pairs with approved OpenRouter model `qwen/qwen3.8-27b`, fixed agreement sampling to cover rare strata, scored the blind agreement sets, chose the 0.74 duplicate threshold from feedback-window pairs, and ran the validation replay.

## What I decided, changed, or verified

Selection-set weighted κ was 1.000 Finnish and 0.870 English, so Qwen remained the selected labeler. Reporting-set weighted κ was 0.884 overall, 0.583 Finnish and 1.000 English; Finnish recall was 0.451, limiting confidence in Finnish proxy labels. At k=10, headline nearest-liked versus average-vector P@10 was 0.93/0.93 for AI/software, 0.47/0.83 for cars/engineering, 0.87/0.93 for science/space, and 0.68/0.89 for Finnish sports. The validation replay had 5,900 complete and 1,300 missing cross-lingual cells. It recorded HEAD `7c0549f95fb19c4e348b7824d3fbb0b497432698` with uncommitted evaluation artifacts; commit and review are needed before the guarded test run. The remote model build and quantization were not captured.
