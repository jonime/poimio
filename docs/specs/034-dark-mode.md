# 034 — Dark mode

**Status:** Approved  
**Milestone:** Final (week 6)  
**Depends on:** 031 (theme color, manifest)  
**Estimate:** 4 h

## Goal

Show Poimio in dark colors when the system uses dark mode, and let users choose Light, Dark, or System from the user menu or anonymous landing page. The theme applies before the first paint, so pages never flash. No new dependency.

## Context

- Tokens: `app/globals.css` already defines `:root` (light) and `.dark` tokens; the Tailwind variant is `@custom-variant dark (&:is(.dark *))`. Nothing adds the `.dark` class today. Components use semantic tokens; there are no raw colors outside `components/ui`.
- Root layout: `app/layout.tsx` (`<html>` with font classes; `viewport.themeColor: "#ffffff"`; body `bg-muted`). The privacy page is a static shell (`ensureStatic = "shell"`), so the layout must not read cookies or headers.
- Production CSP (`next.config.ts`) allows inline scripts (`script-src 'self' 'unsafe-inline'`).
- Logos: `public/full.png` (wordmark, home page) and `public/icon.png` (header) have transparent backgrounds and dark navy parts that would be nearly invisible on a dark background.
- User menu: `components/user-menu.tsx`; the local `components/ui/dropdown-menu.tsx` is a trimmed Base UI version without radio items.
- Toasts: Base UI toast in `components/ui/toast.tsx`, styled with tokens.

## In scope

- An inline theme script in `<head>`, `color-scheme`, and per-mode theme color.
- A Light / Dark / System icon toggle in the user menu, stored in the browser.
- An icon toggle for the same choices on the anonymous landing page.
- A white single-color version of both logos in dark mode.
- A visual pass over every page in both modes.

## Out of scope

- New dark-mode logo files.
- Storing the theme per account or on the server.
- Theme controls on signed-out pages other than the landing page.
- Changing the light theme or the dark token values, except where the visual pass finds unreadable contrast.

## Design notes

**Theme script** (`app/theme-script.tsx`, rendered in the root layout's `<head>`)

- A small inline script that runs before the first paint:
  1. Read `localStorage["poimio-theme"]` (`light`, `dark`, or `system`; anything else or an unavailable storage counts as `system`).
  2. Resolve `system` with `matchMedia("(prefers-color-scheme: dark)")`.
  3. Toggle the `dark` class on `<html>`.
  4. Set the content of `<meta name="theme-color">` to `#ffffff` or `#0a0a0a`.
- With `system`, it also listens for changes to the media query and reapplies.
- It exposes no globals except one function `window.__poimioSetTheme(choice)` that saves the choice and applies it; the menu calls it.
- `<html>` gets `suppressHydrationWarning`, because the class is set before React hydrates. The layout stays static: no cookies, headers, or request-time data.
- `viewport.themeColor` keeps the two media-query entries (light `#ffffff`, dark `#0a0a0a`) for browsers that read them before the script runs.

**CSS**

- `:root { color-scheme: light; }` and `.dark { color-scheme: dark; }`, so scrollbars and form controls match.
- Dark logos: in dark mode both logo images render in white with a CSS filter (a utility class in `app/globals.css`, applied only under `.dark`). The image files stay the same.

**Menu** (`components/user-menu.tsx`)

- A "Theme" group with the same Light, Dark, and System icons as the landing page. In the menu, these use `DropdownMenuRadioGroup` and `DropdownMenuRadioItem` so the existing menu keyboard navigation remains available.
- Selecting one calls `window.__poimioSetTheme` and updates the checked item; the menu reads the stored choice on mount.
- `DropdownMenuRadioGroup`, `DropdownMenuRadioItem`, and `DropdownMenuLabel` are added to `components/ui/dropdown-menu.tsx` from the shadcn `base-nova` source. The change is previewed with `pnpm dlx shadcn@latest add dropdown-menu --diff` and merged by hand, without `--overwrite`.

**Visual pass**

- Every page in both modes on desktop and phone widths: the guest home, feed (cards, exploration and preference reasons, "Also covered by", onboarding card, related list), Liked, History, Tune feed, Sources, Account, the admin pages, About, Contact, Privacy, the login page, toasts, menus, dialogs, swipe backgrounds, and skeletons.
- Any text or control that is hard to read is fixed with semantic tokens, never raw colors or manual `dark:` color overrides.

**Anonymous landing page**

- A visible icon toggle offers Light, Dark, and System, with accessible labels and the same browser preference as the user menu. The selected choice cannot be deselected.

**Privacy page**

- Add to the cookies section: "Your theme choice (Light, Dark, or System) is stored in your browser's local storage and is not sent to Poimio."

## Acceptance criteria

1. **Task 1 — theme script, CSS, and logos**
   1. Unit tests for the script logic (as a pure function): stored values, invalid and missing values, unavailable storage, system resolution, class toggling, theme-color update, and the media-query listener only for `system`.
   2. `pnpm build` passes and the privacy page stays a static shell. In a production-mode local server with the system set to dark, there is no light flash on load (checked with a throttled reload or a Playwright screenshot at first paint), and the `theme-color` meta matches the mode.
   3. The logos render in white only in dark mode; the visual check of both logos is recorded with screenshots.
      [Wordmark: dark](screenshots/034/wordmark-dark.png), [light](screenshots/034/wordmark-light.png); [header: dark](screenshots/034/header-dark.png), [light](screenshots/034/header-light.png).
2. **Task 2 — menu**
   1. Component tests: the three radio items, System as the default, the checked state from storage, and selection calling the setter. Keyboard access as for other menu items.
   2. The `dropdown-menu.tsx` change keeps the existing exports and behavior; existing menu tests pass.
3. **Task 2a — anonymous theme control**
   1. Component tests cover the three labeled choices, the default and stored selection, and selecting a choice. The toggle works with keyboard input and persists the choice through the existing theme setter.
   2. The toggle is visible and usable on the anonymous landing page at desktop and phone widths.
4. **Task 2b — matching signed-in theme control**
   1. The user menu displays the same icon choices, selection, and browser preference as the landing page; component tests cover the choices and selection.
   2. The menu choices are accessible with the keyboard and preserve existing menu navigation.
5. **Task 3 — visual pass, privacy, and docs**
   1. The visual pass is done in both modes at both widths. Fixes use semantic tokens. Screenshots of the feed, the onboarding card, and the related list in dark mode are attached to the AI log entry.
   2. The privacy page includes the text above.
   3. design.md §7 (theme) is updated; plan.md §7.1 marks the spec; the AI log entry follows AGENTS.md (the agent asks the user to confirm the model first).
6. **Every task:** `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass.

## Tasks

- [x] 1. Theme script, `color-scheme`, theme color, single-color dark logos (criterion 1).
- [x] 2. Theme choice in the user menu, dropdown radio items (criterion 2).
- [x] 2a. Anonymous landing-page theme toggle (criterion 3).
- [x] 2b. Matching signed-in theme control (criterion 4).
- [ ] 3. Visual pass, privacy text, docs (criterion 5).

## Decisions

- An inline script instead of `next-themes`: about 20 lines, no new dependency, and it keeps the root layout static.
- The choice is stored in `localStorage`, per browser, not per account: it is a display preference and needs no server data.
- A saved browser choice remains active after sign-out; without a saved choice, the system setting applies.
- The existing class-based `dark` variant and tokens are kept; only the class is applied now.
- Logos render in white in dark mode instead of using new files, so there is one logo to maintain.

## Open questions

- None.
