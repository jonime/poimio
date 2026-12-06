# Onboarding topic review (spec 032, task 1)

- **Date:** 2026-12-04
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Grok 4.7

## What the AI did

Built the topic catalog, embed and review scripts, and unit tests. Ran the approved read-only 14-day production export and local import, then `onboarding:check`. After the user marked the titles, rewrote only the World news descriptions, re-embedded, and re-checked that topic. Recorded the review in `evaluation/onboarding/summary.json`.

## What I decided, changed, or verified

The user marked every row and confirmed the model. Baseline was 10/10 for comparison only. Approved: AI and software 10/10, Cars and machines 8/10, Science and space 8/10, Finnish sports 7/10, Cybersecurity 10/10, Finnish news 10/10, Culture and arts 8/10. World news was 5/10, then 9/10 after the one allowed rewrite. All eight topic IDs stay and are frozen. Lint, typecheck, and 876 unit tests passed.
