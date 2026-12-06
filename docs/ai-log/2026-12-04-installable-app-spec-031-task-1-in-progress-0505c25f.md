# Installable app (spec 031, task 1 in progress)

- **Date:** 2026-12-04
- **Tool:** Codex
- **Model:** GPT-6.1 Terra

## What the AI did

Added the manifest, generated icons, Apple icon and theme metadata, proxy routes, and tests. Icons were generated with Python Pillow 12.1.1: `mkdir -p public/icons`, then `python3 -` with `from PIL import Image; image = Image.open('public/icon.png').convert('RGBA')`; resized to 192 and 512 with `image.resize((size, size), Image.Resampling.LANCZOS).save(f'public/icons/icon-{size}.png')`; composited `image.resize((289, 289), Image.Resampling.LANCZOS)` at `(111, 111)` on `Image.new('RGBA', (512, 512), 'white')` and saved RGB as `public/icons/icon-maskable-512.png`; composited the 180 px resize at `(0, 0)` on a white 180 px RGBA image and saved RGB as `public/icons/apple-touch-icon.png`.

## What I decided, changed, or verified

Model confirmed by user. Lint, typecheck, and 868 unit tests passed (154 integration tests skipped by the unit command); GitHub PR CI, including build and integration, passed. A direct local production build passed. Local HTTP checks verified the manifest, four PNG types and sizes, and homepage metadata; the homepage feed could not load with placeholder local Supabase settings. The maskable safe circle has no nonwhite pixels outside it. Chrome DevTools and deployed device checks remain outstanding.
