# 030 — Account deletion and data export

**Status:** Approved  
**Milestone:** Final (weeks 6–7)  
**Depends on:** 029 (usage logs), 027 (`admins`, admin fallback scores), 026 (`item_clicks`), 022 (`hidden_sources`), 021 (`feed_preferences`, `llm_usage`), 002 (`feedback`)  
**Estimate:** 9 h

## Goal

Let a signed-in user download their data and delete their account themselves, instead of emailing a request. Both live on a new Account page. Deletion is immediate after typing DELETE to confirm.

## Context

- The privacy page says Poimio holds the Google name, email, profile image URL, and account identifiers, and that data is kept until the user requests deletion by email (`app/(app)/privacy/page.tsx`).
- Every per-user table references `auth.users (id) on delete cascade`: `feedback`, `feed_preferences`, `llm_usage`, `hidden_sources`, `item_clicks`, `admins`, `feedback_events`, `feed_served`. The `feedback_events` trigger skips cascades (spec 029), and `feedback.item_id` (`on delete restrict`) does not block account deletion. `source_candidates` and the usage aggregates hold no user IDs.
- Supabase Auth hard delete (`auth.admin.deleteUser(id)`, `shouldSoftDelete` false by default) removes the user's identities, sessions, and refresh tokens. An access token already issued stays valid until it expires. `auth.audit_log_entries` has no foreign key to users and is not deleted.
- `signOut({ scope: "local" })` in the installed `@supabase/auth-js` removes the local session first, then calls `/logout` with the access token. A 401, 403, or 404 counts as signed out; other errors are returned.
- Service-role client: `lib/supabase/service-role.ts`; server client: `lib/supabase/server.ts`; user menu: `components/user-menu.tsx`; session-refresh paths: `proxy.ts` (`sessionRoutes`); served logging: `lib/feed-served.ts`
- Hosted response bodies from Vercel functions are limited to 4.5 MB.

## In scope

- An Account page at `/preferences/account`, linked from the user menu.
- **Download my data:** a JSON export of the account profile and every per-user table.
- **Delete my account:** a confirmation dialog and a server action that hard-deletes the auth user, which cascades to all per-user rows.
- A completeness guard test over tables owned by users.
- Privacy page and docs.

## Out of scope

- A deletion grace period, scheduled deletion, or recovery.
- Editing account details; they come from Google.
- Revoking Poimio's access in the user's Google account (the page links to Google's settings).
- Deleting Auth audit logs, provider logs, and backups (described on the privacy page).
- CSV or ZIP formats; preference embedding vectors; an export queue or streaming.

## Design notes

### Account page (`/preferences/account`)

- Linked as "Account" in the user menu, after Tune feed and Sources. The page verifies the user with `getClaims()` itself and redirects to `/` without one. `/preferences/account` and `/preferences/account/export` are added to `sessionRoutes` in `proxy.ts`; the proxy is not authorization.
- It shows the signed-in email and sign-up date, then **Your data** (a **Download my data** link to the export route) and **Delete account** (an explanation and a destructive **Delete my account** button).
- If the user is an admin (`is_admin()` is `true`), the delete section adds: "You will lose admin access. Another admin can be added with SQL."
- A link to Google's third-party connections page, explaining that deleting Poimio does not revoke the Google sign-in permission.
- shadcn/ui: `Card`, `Button`, `AlertDialog`, `Field`, `Input`, `Alert`.

### Data export (`GET /preferences/account/export`)

- **Gate:** `getUser()` with the user's server client is the single check. A missing or invalid session gives 401, an Auth error gives 503, and both happen before any table read. Every response, including errors, has `Cache-Control: private, no-store`. Tables are read with the **user's own client**, so RLS limits them to the caller's rows; no service role is used. Any query error fails the whole export (500); a partial file is never returned. Payloads, tokens, and raw provider errors are never logged.
- **Paging:** each table is read with a keyset cursor in pages of 1,000:
  - `item_id` for `feedback` and `item_clicks`;
  - `source_id` for `hidden_sources`;
  - `id` for `feed_preferences`, `llm_usage`, `feedback_events`, and `feed_served`;
  - one lookup for `admins`.
  The export is not a point-in-time snapshot: rows pruned or changed while it runs (for example by hourly retention) may be missing or newer.
- **Size and time:** the serialized body is limited to 4 MB and the work to 20 s. If either is exceeded, the route returns 413 with a message to request the export by email from the privacy address. It never returns a truncated success.
- Success: `application/json` with `Content-Disposition: attachment; filename="poimio-data-<YYYY-MM-DD>.json"`.
- **Contents** (an explicit allowlist):
  - `exported_at`, `format_version` (1), and a note that the file covers data stored in the service and that other personal data (logs, backups) can be requested by email.
  - `account` from `getUser()`: `id`, `email`, `created_at`, `last_sign_in_at`, `user_metadata.full_name`, `user_metadata.avatar_url`, and for each identity `provider`, `identity_id`, `created_at`, and `last_sign_in_at`. Tokens, session records, and other metadata fields are excluded.
  - `feedback`: item ID, kind, via, created and updated times, and the item's title, URL, and source name.
  - `feed_preferences`: label, direction, both descriptions, created and updated times (no embedding vectors).
  - `hidden_sources`: source ID and name, hidden time.
  - `item_clicks`: item ID, title, URL, opened time.
  - `feedback_events` and `feed_served`: all columns except `user_id`.
  - `llm_usage`: kind and time.
  - `admins`: whether the user is an admin, and since when.
- Shared data appears only as the titles, URLs, and names attached to the user's own rows.

### Account deletion (server action `deleteAccount(confirmation)`)

1. Validate at runtime that `confirmation` is exactly `DELETE`; otherwise return `confirmation_required` and do nothing.
2. Verify the user with `getUser()` (a server round trip). On failure return `not_signed_in` and do nothing. Use the returned user ID; no ID comes from the client.
3. Call `auth.admin.deleteUser(id)` with the service-role client.
   - **Success** (no error): the deletion is committed.
   - **Error or timeout:** check with the service role whether that already-authorized ID still exists (`auth.admin.getUserById`). If it is gone, treat it as success. If it exists, return `delete_failed`; the account is unchanged. If the check itself fails, return `delete_unconfirmed`: "We could not confirm the deletion. Reload the page or contact us."
4. After a committed deletion, call `signOut({ scope: "local" })` on the server client so the response expires every Supabase auth cookie chunk for this browser. A `/logout` error at this point is ignored: the user and their refresh tokens are already gone.
5. Redirect to `/?account=deleted`. `redirect()` is called outside any `try`/`catch`.

- Server actions keep Next's built-in Origin/Host check; `allowedOrigins` is not widened.
- Nothing about the user or the error body is logged; status codes only.
- **After deletion:** an access token already in another tab or device remains valid until it expires (at most the configured JWT lifetime). It can read shared content that any signed-in user can read, but `getUser()` and refresh fail, the export returns 401, and writes (`set_feedback`, `record_click`, late `feed_served` inserts) fail on their user foreign keys, so no rows reappear.
- **Notice:** the home page reads `account=deleted`, shows "Your account and personal feed data were deleted from the service." once, and replaces the URL without the parameter (`history.replaceState`), so a reload does not show it again. Signing in again with Google creates a new, empty account without admin access.
- **Dialog:** an `AlertDialog` explains what is deleted and that it cannot be undone. The destructive button is enabled only when the text field contains exactly `DELETE`. Pending and error states are shown for each result code.

### Completeness guard

- An integration test lists the app-owned base and partitioned tables in the `public` schema (excluding views) that have either a `user_id` column or any foreign key to `auth.users (id)`. For each one, it asserts that:
  - the export maps it to a top-level key, or it is in an explicit exclusion list with a reason (empty today);
  - its foreign key to `auth.users` is `on delete cascade`.
- A negative case creates a fixture table with an `owner_id` foreign key to `auth.users` inside a local SQL transaction, runs the same catalog query on the same connection, expects the guard to report it, and rolls back. No migration is needed.
- The guard does not cover indirect ownership, other schemas, storage, or provider data; those need review when added (noted in design.md §6).

### Privacy page

- **Retention and deletion:**
  - You can delete your account at any time on the Account page. This immediately removes your account and the personal data stored for the feed: feedback, preferences, hidden sources, item opens, usage logs, and LLM usage records.
  - Authentication audit logs, provider logs, and backups follow their own retention.
  - Source-discovery scores computed before deletion may reflect an administrator's own likes in aggregate form, without a user ID.
  - Email requests remain available.
  - Deleting Poimio does not revoke the Google sign-in permission; this is done in your Google account (link).
- **Your rights:** you can download a copy of the data stored for your account on the Account page; other personal data can be requested by email.

## Acceptance criteria

Each criterion belongs to one task.

1. **Task 1 — deletion** (first, because it carries the main integration risk)
   1. Action tests: a confirmation other than exactly `DELETE` (lowercase, spaces) does nothing; a `getUser()` failure does nothing; the service role is used only after both checks; a delete error with the user still present returns `delete_failed`, keeps the session, and does not redirect; a delete error with the user gone counts as success; a failed existence check returns `delete_unconfirmed`; a `/logout` error after success still expires the auth cookies and redirects; `redirect()` is not swallowed.
   2. Integration tests on local Supabase:
      - A user with rows in every per-user table is deleted. All their rows and the auth user are gone, while a second user's rows and all shared tables are unchanged, and no `feedback_events` are logged. An admin's `admins` row is removed too.
      - With a session captured before deletion, `getUser()` and refresh fail, the export returns 401, and `set_feedback`, `record_click`, and a `feed_served` insert leave no rows.
   3. A response-level test checks the `Set-Cookie` headers expire every Supabase auth cookie chunk, and the redirect location.
2. **Task 2 — export and completeness guard**
   1. Route tests: no session → 401 and an Auth error → 503, both before any read and with `no-store`; the account allowlist (no tokens or other metadata); a query error fails the whole export; the size limit returns 413 with no partial body; no logging of the payload.
   2. Integration tests: a user with more than 1,000 rows in a table gets all of them across keyset pages; a row deleted between pages does not cause another row to be skipped; a second user's rows never appear; no embedding vectors.
   3. The completeness guard passes for the current schema and reports the rolled-back `owner_id` fixture table.
3. **Task 3 — Account page, privacy, and docs**
   1. Component tests: the menu link; email and sign-up date; the admin warning only for admins; the Google connections link; the dialog enables the button only for exactly `DELETE`, shows pending and each error message, and calls the action; the download link; the deleted notice appears once and the parameter is removed, so a reload does not show it.
   2. The privacy page includes the text above; the hosted Auth audit-log retention is checked and noted.
   3. design.md §5.1 (deletion and export, the old-token window) and §6 (cascades and the guard's scope) are updated; plan.md §7.1 marks the spec; the AI log entry follows AGENTS.md (the agent asks the user to confirm the model first).
4. **Every task:** `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; tasks touching the database also pass `pnpm test:integration` with 0 skipped; `pnpm build` passes before release.

## Tasks

- [ ] 1. `deleteAccount` action, existence check, cookie expiry, cascade and old-session tests (criterion 1).
- [ ] 2. Export route with keyset paging and limits; completeness guard (criterion 2).
- [ ] 3. Account page, menu link, dialog, deleted notice, privacy text, docs (criterion 3).

## Decisions

- Deletion is immediate after typing DELETE, with no grace period. Email requests remain available.
- Deleting the auth user is the whole deletion: every per-user table already cascades from `auth.users`, and the completeness guard checks the cascades and the export together.
- A committed delete is success even if sign-out errors; an unclear delete result is checked by ID, never reported as "unchanged" without evidence.
- Both deletion and export use `getUser()`, a server round trip, because one is irreversible and the other discloses all of a user's data.
- The export uses the user's own client, keyset paging, an explicit field allowlist, and size and time limits, and fails rather than returning a partial file.
- An already-issued access token remains valid until expiry; it cannot recreate user rows, and this window is documented rather than worked around.
- "Deleted" means deleted from the active service; audit logs, provider logs, backups, and aggregate scores are described separately.
- Deletion is built and verified first, because it carries the main integration risk.

## Open questions

- None.
