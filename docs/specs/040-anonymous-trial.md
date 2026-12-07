# 040 — Anonymous trial

**Status:** Done<br>
**Milestone:** Final  
**Depends on:** 002, 004, 030  
**Estimate:** 6 h

## Goal

Let visitors try Poimio without a Google account. A **Try it** button creates a
private anonymous account; the visitor can later keep their data by connecting
Google, or the account is deleted automatically.

## Context

- Auth and sign-in: [002](002-auth-feedback.md), hosted Auth settings:
  [004](004-deployment-access.md), account page, export, and deletion:
  [030](030-account-deletion-export.md).
- Security rules: [design.md](../design.md) and AGENTS.md.
- Supabase docs: [anonymous sign-ins](https://supabase.com/docs/guides/auth/auth-anonymous),
  [identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking).

## In scope

- **Try it** on the guest home page, below **Sign in with Google**, with a short
  explanation underneath.
- Anonymous users use the app like any signed-in user, including search and feed
  tuning with the existing per-user limits.
- Account page: show that the account is a trial and offer
  **Connect Google to keep your data**.
- Scheduled deletion of anonymous users 30 days after creation.
- Privacy policy, README, and hosted Auth setup updated.

## Out of scope

- CAPTCHA (rely on the Supabase anonymous sign-in rate limit, 30 per hour per IP).
- Merging a trial into an existing Google account.
- Separate usage metrics for anonymous users.
- Email/password or other providers for trial upgrade.

## Design notes

- **Sign-in:** a server action calls `signInAnonymously()` with the server
  client, verifies the result with `getClaims()`, and redirects to `/`, like the
  password action. Errors show a generic message under the button.
- **Identity:** anonymous users have the `authenticated` role and
  `is_anonymous: true` in their JWT. RLS and RPCs are unchanged; owner-only
  isolation already applies. The UI reads `is_anonymous` from verified claims
  only for presentation.
- **Upgrade:** the client calls `linkIdentity({ provider: "google" })` with the
  existing `/auth/callback` redirect. The same user ID is kept, so all data stays.
  Requires manual identity linking (`enable_manual_linking = true` locally, and
  **Allow manual linking** on the hosted project). If the Google account already
  belongs to another Poimio user, linking fails; the callback redirects to
  `/preferences/account?error=link-exists` and the account page explains that the user should sign out and
  sign in with Google (trial data is not merged).
- **Cleanup:** the hourly scheduled route also removes anonymous users created
  more than 30 days ago, in a bounded batch, using the service role. Per-user
  data is removed by the existing `on delete cascade`. A cleanup failure is
  logged and does not stop ingestion, like usage-log pruning. Prefer a
  service-role-only SQL function; fall back to the Auth admin API if the
  service role cannot delete from `auth.users`. The fallback selects a bounded
  batch with a service-role-only invoker function and rechecks each user via
  the Auth admin API before deletion. This does not make the check and deletion
  atomic: an upgrade between them could still be deleted.
- **Copy:** button **Try it**; text below: "No account needed. Your trial is
  private to this browser and deleted after 30 days." The account page replaces
  the email with **Trial account** and states the deletion date. The Google
  connections note is hidden for trial accounts.

## Acceptance criteria

1. A signed-out visitor sees **Try it** and its explanation below **Sign in with
   Google**; clicking it lands on the signed-in feed with onboarding. Signed-in
   users do not see it.
2. The action verifies claims before redirecting; failures show a generic error
   and leave no session. Unit tests cover success and failure.
3. Two anonymous users cannot read or modify each other's per-user rows
   (integration test), and anonymous users can use feed, feedback, search, and
   tuning RPCs within existing limits.
4. Trial accounts show **Trial account**, the deletion date, and **Connect Google
   to keep your data** on the account page; Google accounts do not.
5. Linking Google keeps the user ID and data, and the account is no longer
   anonymous. An already-used Google account shows the `link-exists` message.
6. Cleanup deletes only anonymous users older than 30 days, including their
   per-user rows, and leaves permanent users and newer trials (integration test).
7. Privacy policy describes trial accounts and their 30-day deletion; README
   documents the hosted settings (anonymous sign-ins and manual linking on).
8. `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm test:integration`
   (0 skipped) pass.

## Tasks

- [x] 1. Enable anonymous sign-ins and manual linking in `supabase/config.toml`;
      add the **Try it** button and server action with unit tests (criteria 1, 2).
- [x] 2. Integration tests for anonymous users: isolation and RPC access
      (criterion 3).
- [x] 3. Trial state in the account page, Google linking, and the
      `link-exists` callback error (criteria 4, 5).
- [x] 4. Scheduled cleanup of old anonymous users with integration tests
      (criterion 6).
- [x] 5. Privacy policy, README, and spec 004 hosted Auth note (criterion 7).

## Decisions

- Anonymous sign-in replaces the shared demo account idea (7 Dec 2026).
- Anonymous users get the same AI features and per-user limits as Google users.
- Trials are deleted 30 days after creation, not after 30 days of inactivity;
  Supabase does not record activity on token refresh, and a fixed date is easy to
  explain.
- Trial details and Google linking appear on the account page only, not in the
  user menu (7 Dec 2026).
- Connection errors are shown on the account page, not the feed (7 Dec 2026).
- The user accepts the small upgrade/deletion race in the Auth admin API
  fallback (7 Dec 2026).
- The user verified Google linking and retention of trial data (7 Dec 2026).

## Open questions

- None.
