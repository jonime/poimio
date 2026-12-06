# Installable app spec (031)

- **Date:** 2026-12-04
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** Claude Opus 5.5

## What the AI did

Checked the remaining roadmap item (polish), found that spec 008 task 6 already has its code (remote cache, timing logs, streamed header) and only needs a production timing check, and drafted spec 031: `app/manifest.ts`, icons generated once from `public/icon.png` (including a maskable icon and an Apple touch icon), light and dark theme color, and proxy allowlist entries, with no service worker.

## What I decided, changed, or verified

The user chose the installable app only and dropped keyboard shortcuts. Noted that `proxy.ts` answers only allowlisted paths and that the CSP already allows a same-origin manifest. The user confirmed the model. An independent review (rubber-duck subagent started on GPT-6.2 Sol) found 1 blocking and 3 other issues; the agent verified that `metadata.icons` in `app/layout.tsx` would suppress a file-convention Apple icon and that dark mode is never activated, and applied all fixes: the Apple icon via `metadata.icons.apple` at `/icons/apple-touch-icon.png`, Markdown-Accept proxy tests, desktop/Android/iOS device checks by the user, the circular maskable safe zone, and a single white theme color. Spec remains Draft; documentation only.
