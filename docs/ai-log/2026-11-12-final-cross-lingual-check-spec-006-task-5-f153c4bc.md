# Final cross-lingual check (spec 006 task 5)

- **Date:** 2026-11-12
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6.1 Terra

## What the AI did

Generated candidate Finnish-English article pairs using Qwen 3.8 27B via OpenRouter and scored confirmed pairs on the non-provisional snapshot.

## What I decided, changed, or verified

Confirmed or rejected all 57 proposals, with 28 confirmed. All 28 exceeded the random-pair 95th percentile for both raw and centered vectors; the first 10 passed the 9-of-10 gate for both. The 95th percentiles from 10,000 random pairs were 0.325 raw and 0.164 centered.
