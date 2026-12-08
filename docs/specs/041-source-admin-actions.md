# 041 — Source descriptions and admin actions

**Status:** In progress  
**Depends on:** 024 (source descriptions), 027 and 036 (source discovery and approval)

## Goal

Describe newly approved sources without waiting for ingestion, and give admins actions to generate a description, deactivate or restore a source, and permanently remove a source. Sources are shared by all users.

## Design

- On successful source approval, use the candidate's existing sample titles and source details to generate the English description using the bounded request and validation from spec 024. This applies to manual, catalog and web candidates. If a source already has a description, do not overwrite it. Approval succeeds even if there are no usable titles, no API key, or generation or saving fails. There is no automatic ingestion-time retry.
- After verified admin authorization, a Sources-page menu offers **Generate description** for an active source. Use recent stored item titles; when there are none, use the approved candidate's sample titles if available. If there are no usable titles, show an actionable error. Generation can replace an existing description; report success or failure and leave the old value intact on failure. Guard against overwriting a concurrent change.
- **Deactivate** stops ingestion and excludes the source from feed and discovery results for all users, but retains items, likes, history, and preferences. Admins can see deactivated sources and **Restore** them. Existing per-user visibility switches remain personal and separate.
- **Remove permanently** removes the source and its related ingested items, feedback, clicks, and item-level usage records for all users. Confirm the permanent consequences in the UI. Clean up the related candidate so the same source can be added later. Do this transactionally and handle concurrent ingestion safely; never expose direct shared-table writes to users. No source is removed as part of implementation or deployment.
- Every action verifies the caller and admin membership itself before using the service role. Treat feed titles as untrusted; keep secret keys server-side, request timeouts and size limits. No production data is changed as part of implementation.

## Tasks and acceptance criteria

- [x] 1. Extract the existing source-description request for reuse and generate a missing description after successful approval using candidate titles. Test request bounds and validation, successful generation, no titles, errors, authorization, other decisions, and concurrent description updates. Run lint, typecheck, unit tests and local integration tests with zero skipped.
- [x] 2. Add the admin description action and Sources-page menu, including existing sources and failure states. Test authorization, generation, replacement and concurrent updates; run lint, typecheck, tests and local integration tests with zero skipped.
- [x] 3. Add admin deactivate and restore actions and UI, ensuring inactive sources are excluded from relevant discovery/feed paths while existing user data remains available. Test permissions, reactivation, ingestion, feed and saved data; run lint, typecheck, tests and local integration tests with zero skipped.
- [x] 4. Add transactional permanent removal and confirmation, with related item, user-data and candidate cleanup and safe concurrency. Test admin-only access, rollback, cleanup, re-adding and ingestion races; run lint, typecheck, tests and local integration tests with zero skipped.
- [ ] 5. Update design and operational documentation and record significant AI-assisted work as required by AGENTS.md.
