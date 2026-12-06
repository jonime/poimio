# Fetch module (spec 001 task 4)

- **Date:** 2026-10-28
- **Tool:** OpenCode agent
- **Model:** Qwen3 27B (MTPLX)

## What the AI did

Implemented `lib/fetch.ts`: conditional GET from stored etag/last-modified, 15 s timeout, 5 MB body limit (fast-fail on content-length plus streamed enforcement), identifying User-Agent, worker-pool concurrency (default 4), per-source error isolation (never throws); 14 unit tests with a stubbed fetch

## What I decided, changed, or verified

Verified lint/typecheck/tests (14/14) and a live smoke test (Yle + BBC 200s with etags, 304 on repeat with stored etag, 404 isolated); kept Node's built-in fetch (no new dependency) and left the SSRF private-IP block out since feed URLs are admin-curated
