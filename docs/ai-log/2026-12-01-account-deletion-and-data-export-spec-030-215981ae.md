# Account deletion and data export spec (030)

- **Date:** 2026-12-01
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Claude Opus 5.5

## What the AI did

Confirmed that every per-user table cascades from `auth.users` and drafted spec 030: an Account page with a JSON export read through the user's own client (paged, no embedding vectors), immediate deletion via `auth.admin.deleteUser` after typing DELETE and a `getUser()` check, a completeness guard test over `user_id` columns and their cascades, and privacy page updates.

## What I decided, changed, or verified

The user chose an Account page, immediate deletion with typed confirmation, JSON, and personal data without vectors, and confirmed the model. An independent review (rubber-duck subagent started on GPT-6.2 Sol) found 2 blocking and 5 other issues; the agent verified that local `signOut` still calls `/logout` in the installed SDK, and the user approved all fixes: committed-delete success with an existence check on unclear results and cookie expiry tests; a `getUser()` gate and an explicit profile and identity allowlist; keyset paging with size and time limits; old-session tests; a broader guard with a rolled-back fixture; qualified deletion wording and the Google connections link; deletion first and a 9 h estimate. Spec remains Draft; documentation only.
