# Description-quality experiment (spec 009, completed reduced pilot)

- **Date:** 2026-11-17
- **Tool:** GitHub Copilot app
- **Model:** GPT-6.1 Sol (`gpt-6.1-sol`)

## What the AI did

Verified APIs; implemented offline heuristics, stratified sampling, blind resumable labelling, guarded Jev/OpenAI clients, response caching, frozen configuration, and audit-only reports. Ran dev judging and two held-out measurements over 150 articles and 8 videos. Preserved text-free evidence and kept full-text inputs/disagreements local.

## What I decided, changed, or verified

Confirmed the exact model for this final consolidated update. Approved the reduced scope: 30 dev labels, 30 audit labels, 10 delayed repeats, and a deferred replacement probe. In the audit, H1 and Jev missed the sole unusable item and rejected two weak items; OpenAI found that item, but one positive and no Finnish positives cannot certify accuracy. Repeat binary agreement was 90% with κ = 0. Both held-out runs had no API errors or retries. Jev binary decisions were 100% stable (96.7% three-way); OpenAI binary stability was 98.7%. Recommended no production gate from this pilot; an OpenAI follow-up is optional future work. Lint, typecheck, and all 555 unit tests passed. No database or production pipeline changes were made.
