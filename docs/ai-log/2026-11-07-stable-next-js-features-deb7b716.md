# Stable Next.js features

- **Date:** 2026-11-07
- **Tool:** GitHub Copilot chat (VS Code)
- **Model:** GPT-6.1 Terra

## What the AI did

Enabled typed routes and route type generation, added static-shell settings for public information pages, and streamed authenticated Feed and Liked content behind loading states.

## What I decided, changed, or verified

Approved replacing the wildcard Markdown 404 with Next.js's standard 404 so typed routes reject typos. Kept request-time verified public headers, so their guardrail covers the shell, not full navigation. Lint, typecheck, build, 412 unit tests, and 63 local integration tests passed; the integration suite required one worker to avoid fixture interference. Browser checked sign-in, Like, and Feed/Liked navigation; removed the disposable account and fixtures.
