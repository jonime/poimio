# 031 — Installable app

**Status:** Approved  
**Milestone:** Final (week 6)  
**Depends on:** —  
**Estimate:** 2 h implementation, plus device checks by the user

## Goal

Let users add Poimio to their home screen or install it as a desktop app, so it opens in its own window like an app. No offline mode.

## Context

- Next.js manifest file convention: `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/01-metadata/manifest.md` (`app/manifest.ts` returning `MetadataRoute.Manifest`, served at `/manifest.webmanifest`); icon conventions: `app-icons.md` in the same folder.
- Current icons: `public/icon.png` (1254 × 1254) and `public/full.png` (wordmark). `app/layout.tsx` sets `metadata.icons` to `{ icon: "/icon.png", apple: "/icon.png" }`. In the installed Next.js, a `metadata.icons` object suppresses file-convention icons such as `app/apple-icon.png`, so the Apple icon is set through metadata.
- `proxy.ts` answers only known paths; everything else gets its 404 handling. Public files are listed in `otherRoutes` (`/icon.png`, `/full.png`, `/robots.txt`, …).
- Production Content Security Policy (`next.config.ts`): `default-src 'self'` and `img-src 'self' https:` already allow a same-origin manifest and icons.
- Theme colors: `--background` in `app/globals.css` is `oklch(1 0 0)` (`#ffffff`). The file also defines `.dark` tokens, but nothing activates dark mode, so the app always renders light.
- `proxy.ts` compares only the pathname, and existing request tests (`app/public-representation.test.ts`) cover the Markdown 404 branch for `Accept: text/markdown`.

## In scope

- `app/manifest.ts`.
- PNG icons at 192 and 512 px, a maskable 512 px icon, and a 180 px Apple touch icon, generated once from `public/icon.png` and committed.
- A white theme color.
- Proxy allowlist entries for the new paths.

## Out of scope

- A service worker, offline pages, caching, or push notifications.
- An install prompt or button in the UI (browsers offer installation themselves).
- Splash screens beyond what the manifest provides.
- New dependencies.

## Design notes

**Manifest** (`app/manifest.ts`)

- `name: "Poimio"`, `short_name: "Poimio"`, `description` equal to the site description in `app/layout.tsx`.
- `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `background_color: "#ffffff"`, `theme_color: "#ffffff"`, `lang: "en"`.
- `icons`: `/icons/icon-192.png` (192 × 192, `purpose: "any"`), `/icons/icon-512.png` (512 × 512, `any`), `/icons/icon-maskable-512.png` (512 × 512, `maskable`).
- Static: no request-time APIs, so Next caches it.

**Icons**

- Generated once from `public/icon.png` with a throwaway command (for example `pnpm dlx sharp-cli`), not a script or dependency in the repository and without changing `pnpm-workspace.yaml` build approvals. The exact tool, version, and commands are recorded in the AI log.
- `public/icons/icon-192.png` and `public/icons/icon-512.png`: the icon resized, transparency kept.
- `public/icons/icon-maskable-512.png`: the icon centered on an opaque `#ffffff` square, scaled so the artwork fits inside the maskable safe zone, a circle with a radius of 40% of the icon width. Platform masks then never crop it. Transparent `any` icons are valid; Android may inset them on a white background.
- `public/icons/apple-touch-icon.png` (180 × 180): the icon on a `#ffffff` background, since iOS does not use transparency. `metadata.icons.apple` in `app/layout.tsx` points to it with `sizes: "180x180"` and `type: "image/png"`; `icons.icon` stays `/icon.png` for the browser tab.

**Theme color**

- `app/layout.tsx` exports `viewport` with `themeColor: "#ffffff"`. Dark browser chrome waits until the UI supports dark mode.

**Routing**

- `/manifest.webmanifest`, `/icons/icon-192.png`, `/icons/icon-512.png`, `/icons/icon-maskable-512.png`, and `/icons/apple-touch-icon.png` are added to `otherRoutes` in `proxy.ts`. They are public, need no session, and never trigger the 404 handling.

## Acceptance criteria

1. **Task 1 — manifest, icons, and routing**
   1. A unit test for `app/manifest.ts` checks the fields above and that every icon path exists in `public/` with the stated pixel size.
   2. Proxy tests: the inventory test lists every new path. Table-driven `GET` and `HEAD` requests with `Accept: text/markdown` pass each new path through with no redirect, no session refresh, and no Markdown 404; an unknown path still returns the Markdown 404.
   3. `pnpm build` passes. In a production-mode local server:
      - `/manifest.webmanifest` returns `application/manifest+json` with the content above;
      - each icon returns 200 with `image/png` and its stated size;
      - the home page has `<link rel="manifest">`, exactly one `apple-touch-icon` link that points to `/icons/apple-touch-icon.png` (180 × 180), the `/icon.png` tab icon, and a `theme-color` meta tag of `#ffffff`.
   4. Chrome DevTools (Application → Manifest) reports no manifest or icon errors, and its maskable preview shows the artwork inside the safe zone.
   5. **Device checks (by the user, on the deployed `https://www.poimio.cc/`):** install and relaunch from desktop Chrome, Chrome on Android, and Safari on iOS (with "Open as Web App" where offered). Each shows the new icon and opens at `/` without browser tab chrome. No automatic install prompt is required. The results are recorded in the AI log.
2. **Task 2 — docs**
   1. design.md §5 (stack) notes the manifest and that there is no service worker; plan.md §7.1 marks the spec; the AI log entry follows AGENTS.md (the agent asks the user to confirm the model first).
3. **Every task:** `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass.

## Tasks

- [ ] 1. Manifest, generated icons, Apple icon metadata, theme color, proxy routes, tests, build and DevTools checks (criteria 1.1–1.4); device checks by the user (criterion 1.5).
- [ ] 2. Docs (criterion 2).

## Decisions

- Installable only, without a service worker: the feed is always fetched live, and an offline mode would add caching and stale-data questions for little benefit.
- Icons are generated once and committed, so no image library becomes a dependency.
- The Apple touch icon is set through `metadata.icons.apple`, because the layout's icon metadata suppresses the file convention.
- A single white theme color, because the app has no active dark mode yet.
- Keyboard shortcuts were considered for this spec and left out by the user; the guest preview cache (spec 008 task 6) is closed separately as a production verification.

## Open questions

- None.
