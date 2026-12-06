# Freeze and one-time test-window run (spec 021 task 0)

- **Date:** 2026-11-23
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Grok 4.7

## What the AI did

On clean `main` at `c65b6c8`, froze the production treatment (`blend`, alpha 0.5, centered, lambda 0.5, recency 0, diversity 0, exploration on) and ran the guarded test-window replay, then wrote the validation parity baseline with no preferences.

## What I decided, changed, or verified

Confirmed the model. Test result `evaluation/results/test-5c4b9226cf16d14720a63969c11b696fd32bdefa839d41e141f07e2acd40bb0f.json`: production headline objective 0.8297, coverage 0.5833, EN to FI 0.3810, FI to EN 0.6682, next to the same-treatment validation objective 0.8213 in `evaluation/results/parity-021-production.json`. Recorded in design.md section 4.5. Spec 006 no longer defers the test run. The result files are ready for review and commit.
