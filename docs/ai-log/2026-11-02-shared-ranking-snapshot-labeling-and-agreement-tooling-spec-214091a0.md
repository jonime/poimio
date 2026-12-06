# Shared ranking, snapshot, labeling, and agreement tooling (spec 006 tasks 1–4)

- **Date:** 2026-11-02
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6 Luna

## What the AI did

Added reusable SQL `rank_items` with feed delegation and integration tests; added guarded snapshot export/import with manifests, row/vector hashes, and local-only import; added four evaluation personas, a resumable local MTPLX label runner, and stratified agreement sampling with weighted scoring.

## What I decided, changed, or verified

Applied migrations only to local Supabase. Lint and typecheck passed; unit tests passed (278 passed, 41 opt-in tests skipped); local integration tests passed (43 passed, 0 skipped). Confirmed MTPLX base URL `http://127.0.0.1:8888/v1` and served model `mtplx-qwen38-27b-optimized-speed-fp16`; no production export or labeling run was performed because the snapshot does not yet meet the 14-day coverage requirement.
