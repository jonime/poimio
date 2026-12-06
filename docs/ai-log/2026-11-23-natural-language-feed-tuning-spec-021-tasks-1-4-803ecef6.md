# Natural-language feed tuning (spec 021, tasks 1–4)

- **Date:** 2026-11-23
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Grok 4.7

## What the AI did

Added `feed_preferences` and `llm_usage` with owner-only RLS, the 20-row cap, and `reserve_llm_call`; added preference signals to the scorer and `get_feed`; added tune, flip, and delete actions; added the preferences page; ran check 1 (`evaluation/results/preferences-021-check1.json`) and check 2 (`evaluation/results/preferences-021-check2.json`).

## What I decided, changed, or verified

Confirmed the model. Check 1, validation window, production blend, exploration off: `more` raised cold-start precision@10 from 0.20, 0.20, 0.20, and 0.00 to 0.90, 0.50, 0.80, and 0.60 for AI and software, cars and engineering, science and space, and Finnish sports (4 of 4; target 3). `less` lowered the B-exclusive share in 12 of 12 (target 10): AI+cars 0.56 to 0.44 and 0.22 to 0.19; AI+science 0.45 to 0.30 and 0.44 to 0.34; AI+sports 0.40 to 0.33 and 0.42 to 0.31; cars+science 0.22 to 0.13 and 0.47 to 0.30; cars+sports 0.34 to 0.22 and 0.43 to 0.24; science+sports 0.51 to 0.23 and 0.37 to 0.19. Composite precision@10 fell in 7, stayed in 4, and rose in 1. `less` is a soft penalty, not a filter. Description-to-article similarity was a hypothesis tested by check 1; it did not compare sentences with labels. Check 2: the user marked 12 of 12 outputs correct. Splits of two named subjects were accepted. Empty lists for the ambiguous and off-topic requests were correct. The injection attempt was ignored. Negation stayed in `direction`. Command-like and first-person descriptions were accepted because they named the subject positively. The prompt was not tuned. Limit decided: 10 requests per user per rolling 24 hours, counted before the call; a failed call still counts. Recorded in design.md sections 2, 2.5, 2.6, and 6. Lint, typecheck, and unit tests passed (621 passed, 93 skipped). Table and scorer integration tests had passed earlier (95 passed, 0 skipped); page work did not change SQL.
