# 036 — Source management

**Status:** Implemented

## Goal

Group active feeds and video channels on Sources, and let admins submit new shared sources for review in Source discovery.

## Design

- Sources displays Feeds (`rss`) and Videos (`youtube`) as separate groups, omitting empty groups. Within each group, enabled sources appear before disabled sources on page entry or reload; both sets are sorted by name. Switching visibility leaves rows in place until the page is entered or reloaded.
- Admins can submit an RSS/Atom feed, a website advertising one, a YouTube channel ID or handle URL, or a YouTube feed URL. Fetch every URL and redirect through the existing public URL protections. If discovery fails, ask for a direct feed URL.
- Prefill name and Finnish or English language where available and require admin confirmation. Validate that the feed is readable and parseable without requiring recent items. Report duplicates and failures.
- Save a manual pending candidate; an admin approves or rejects it in discovery. Approval adds it to the shared active sources transactionally. No scoring is required. Existing ingestion picks it up on its next run.
- Preserve admin authorization, source RLS and anonymous column grants. Manual candidate approval must remain service-role-only.

- Admins can add and approve a source in a dialog on the Sources page while seeing the current source list. Pending candidates remain available in Source discovery if the dialog is closed.

## Tasks and acceptance criteria

- [x] 1. Group Sources by kind; test ordering, switches, empty groups, and errors. Run lint, typecheck, and test.
- [x] 2. Add admin manual candidate discovery and confirmation, including safe website and YouTube resolution, validation and duplicate handling. Test supported inputs, errors, safe redirects, and authorization. Run lint, typecheck, test, and local integration tests with zero skipped.
- [x] 3. Add transactional manual candidate approval and rejection, update discovery UI and documentation. Test authorization, repeated and concurrent decisions and ingestion visibility. Run lint, typecheck, test, and local integration tests with zero skipped.
- [x] 4. Update plan and design documentation and record significant AI-assisted work as required by AGENTS.md.

- [x] 5. Move manual source submission to an admin-only Sources dialog, allow approval there, and retain pending candidates in discovery. Test admin visibility, dialog submission and approval, and failure states; run lint, typecheck, and test.

- [x] 6. Order enabled sources before disabled sources in each group on page entry, preserving row positions during switches and refreshes triggered by actions; verify sorting and stable ordering, lint, typecheck, and tests.
