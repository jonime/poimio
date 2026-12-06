# Trending stories spec (028) and next-feature planning

- **Date:** 2026-11-27
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Claude Opus 5.5

## What the AI did

Reviewed remaining open tasks, proposed new feature candidates, and drafted spec 028: per-request same-language clustering of the last 24 hours with the spec 025 walk, stories from 3+ publishers (URL host), a `/trending` page with grouped cards and feedback, and a data check on the frozen snapshot with a threshold rule and a 16-of-20 coherence gate.

## What I decided, changed, or verified

Spec 025 found few same-story pairs at 0.74, so the threshold is chosen from {0.74, 0.68, 0.62} by data and human review, or the spec stops. The user chose trending, usage metrics, account deletion/export, and polish; the latter three are listed as planned. An independent review (rubber-duck subagent started on GPT-6.2 Sol) found 2 blocking and 5 other issues, including a mismatched frozen snapshot (3,548 rows vs 3,283 in the manifest) and a diagnostic of only 9/11/17 qualifying stories over about 15 days. The agent restored the frozen `items.jsonl` by keeping the manifest-listed rows, which matched every per-row hash and pass `validateSnapshotData`. It imported 14 days of production content (read-only export, no user data) into a reset local Supabase. The user then cut the spec before implementation. The user confirmed the model. Documentation only, plus local data restore.
