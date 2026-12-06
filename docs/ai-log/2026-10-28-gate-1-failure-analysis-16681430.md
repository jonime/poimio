# Gate 1 failure analysis

- **Date:** 2026-10-28
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Claude Opus 5.5

## What the AI did

Inspected the judged top-10 lists and ran read-only queries on the local database: nearest-liked's science list was 9/10 unrelated Finnish news; random-pair cosine was Finnish–Finnish 0.232, English–English 0.148, Finnish–English 0.077. Tested per-language mean centering with temporary tables: all pair means dropped to about 0 and a Finnish energy article's neighbours became topical, including English ones

## What I decided, changed, or verified

Diagnosed a language bias in the embeddings rather than a flaw in nearest-liked. Added language centering to design §1 and a gate 1 re-run with centered vectors (spec 001 task 13); the cross-lingual check (task 11) now reports raw and centered results
