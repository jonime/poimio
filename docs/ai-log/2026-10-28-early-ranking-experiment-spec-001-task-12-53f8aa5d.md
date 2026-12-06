# Early ranking experiment (spec 001 task 12)

- **Date:** 2026-10-28
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6 Luna

## What the AI did

Added deterministic sample freezing, blind ranking export, and precision@10 scoring for nearest-liked, average-vector, and newest-first; used two bilingual personas with five liked items each and manually judged the merged top-10 candidates

## What I decided, changed, or verified

Ran against local Supabase with 306 embedded items; froze 300 (97 Finnish, 203 English). Macro precision@10: nearest-liked 0.65, average-vector 1.00, newest-first 0.30 (AI/software: 0.90/1.00/0.40; science/environment: 0.40/1.00/0.20). Gate 1 failed: nearest-liked did not match average-vector. Use average-vector as fallback and investigate embedding input, lambda, and sample before choosing the ranking for the UI
