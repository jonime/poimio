# Remove application allowlist (spec 004 amendment)

- **Date:** 2026-10-30
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6.1 Sol

## What the AI did

Removed email-based access policies and RPC checks in a forward migration, the no-access page, app guard RPC, and admin CLI; retained an identity-only compatibility RPC for migration-first deployment; updated tests and access documentation.

## What I decided, changed, or verified

Requested open authenticated access while preserving Google login and owner-only feedback RLS. Applied the migration only to local Supabase without resetting data; all 32 integration tests passed with 0 skipped. Lint passed with two existing image warnings, typecheck and 204 normal-run tests passed, and ranking SQL was verified unchanged apart from access-check removal. Production was not changed; Google OAuth publishing remains an external setup step.
