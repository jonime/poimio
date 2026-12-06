# AI description style activation (spec 023, tasks 1-2)

- **Date:** 2026-11-24
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** MAI Code 2

## What the AI did

Added the frozen old-vs-new tooling, deterministic 24-item bilingual sample, narration diagnostic, blind review workflow, and text-free run summaries. Compared the old prompt with one revised candidate.

## What I decided, changed, or verified

Confirmed the model. Run 1 was rejected: 3 wins, 9 losses, 12 ties, 62.5% wins plus ties. Revised run 2 produced 14 wins, 2 losses, 8 ties, 91.7% wins plus ties, narration openings 5 to 0 overall, and zero unsupported or wrong-language outputs in 24 pairs. Finnish had 8 wins, 2 losses, and 0 narration openings for both prompts; the user approved activation despite the strict fewer-than-current local miss at 0 to 0. The six later-sentence narration flags were retained as a limitation. Production now uses the approved candidate; existing descriptions are not regenerated.
