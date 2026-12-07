# Anonymous trial

- Date: 2026-12-07
- Task: Spec 040 anonymous trial implementation
- Tool: Codex
- Model: GPT-6.1 Terra (confirmed by the user)
- AI work: Added anonymous sign-in, trial account presentation, Google linking and callback handling, and anonymous-user isolation and RPC tests; investigated cleanup permissions and the upgrade/deletion race.
- Human: Requested trial information and connection errors on the account page rather than the user menu or feed, confirmed the model, and accepted the remaining race in the Auth admin API cleanup fallback. Google linking verification remains open.
