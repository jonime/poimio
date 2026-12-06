# Cold-start feed performance

- **Date:** 2026-12-06
- **Task:** Spec 026, task 7 — cold-start feed performance follow-up
- **Tool:** Codex
- **Model:** GPT-6.1 Terra, confirmed by the user

## What the AI did

Investigated slow production feed navigation using read-only diagnostics and identified unnecessary click-similarity scoring for cold-start users. Added a forward migration to skip this scoring while retaining click exclusion and story references, and added integration tests for cold-start and personalized behavior. On an isolated local fixture with 3,204 recent items and four clicks, the median of 10 warm calls fell from 768.7 ms to 69.5 ms; the 30 returned rows, including scores, matched within the same transaction. Verified the browser flow, lint, typecheck, unit tests, and 171 integration tests with none skipped. The isolated integration runner's port checks were adjusted in its disposable copy.

## What the human decided, changed, or verified

The user requested the investigation and implementation, asked for a separate development port, and confirmed the model. Review of the changes and any production migration remain with the human.
