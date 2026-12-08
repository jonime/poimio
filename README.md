# Poimio

Poimio is an AI-powered personal content discovery app. It collects news, articles, and videos from Finnish and English RSS/Atom/YouTube feeds and learns what each user is interested in from simple feedback (_Like_, _Not interested_, _Seen_). The feed is a list of links; clicking an item opens the original site. Signed-out visitors see a guest preview of recent items.

> **Status:** Course project deployed at [poimio.cc](https://poimio.cc). The evaluation harness and its held-out test run are complete ([results](docs/design.md#45-held-out-test-run)).
>
> Solo project for an AI course (7 weeks, 135 h): plan due 8 Nov, prototype with demo video due 22 Nov, final version due 13 Dec 2026.

**Agent readiness:** Poimio scored **100/100** on 6 November 2026. [Is Agentic scan](https://is-agentic.com/scan/poimio.cc)

## How it uses AI

- **Multilingual embeddings** (`text-embedding-3-small`, 512 dimensions) represent every item. Each language's mean vector is subtracted, so interests transfer between Finnish and English content.
- **Recommender:** a blend of nearest-positive and average-vector similarity, with a penalty for negative signals, ranks items. Likes, preferences, and opens contribute signals; selected slots explore sources. Cards explain their ranking or why they were included. The tuned default does not add a recency bonus.
- **AI descriptions:** when a feed has no usable description, `gpt-6-luna` summarizes the extracted article text. Cards show where each description came from.
- **Other AI features:** natural-language feed preferences, semantic search, related items, and embedding-based same-story grouping. Source discovery includes a catalog and administrator-initiated web search. The LLM does not rank items.
- **Evaluation:** a held-out replay with simulated personas compared the production scoring treatment against nearest-liked, newest-first, random, and average-vector baselines. The blend scored 0.8297 on the mean precision@10 objective; average-vector scored 0.8485 but covered fewer interests. Relevance labels are AI-generated proxies checked against manual labels, not real-user satisfaction. Later feed behaviors such as story grouping were not part of this test. See [the results and limitations](docs/design.md#45-held-out-test-run).

## Tech stack

Next.js (App Router, TypeScript) on Vercel · Tailwind CSS v4 + shadcn/ui · Supabase Postgres + pgvector · Supabase Auth (Google and anonymous trials) with Row Level Security · OpenAI `text-embedding-3-small` and `gpt-6-luna` · Vercel Schedules for hourly ingestion · GitHub Actions for CI and manual ingestion fallback · Vitest

## Documentation

| Document                         | Contents                                                    |
| -------------------------------- | ----------------------------------------------------------- |
| [docs/plan.md](docs/plan.md)     | Goals, deliverables, scope, schedule, risks, decisions      |
| [docs/design.md](docs/design.md) | Architecture, recommender, evaluation, security, data model |
| [docs/feeds.md](docs/feeds.md)   | Feed catalog                                                |
| [docs/specs/](docs/specs/)       | Feature specs (spec-driven development)                     |
| [docs/ai-log.md](docs/ai-log.md) | Log of AI-assisted development work                         |
| [Final deliverable](docs/course/final-deliverable.md) | Course results and reflection |
| [AGENTS.md](AGENTS.md)           | Instructions for AI coding agents                           |

## Getting started

Use Node.js 26 and pnpm 12.26.0 (see `package.json`). Install dependencies with `pnpm install --frozen-lockfile`. Local Supabase setup requires the Supabase CLI and a Docker-compatible container runtime; see [Database integration tests](#database-integration-tests) and [Google sign-in setup](#google-sign-in-setup).

Copy `.env.example` to `.env.local` and set the local Supabase URL, anon key, service-role key, and OpenAI key as needed. Keep the service-role and OpenAI keys server-side; never expose them through `NEXT_PUBLIC_` variables.

Start the configured local Supabase stack and run `pnpm dev`, then open `http://localhost:3001`. Run `pnpm lint`, `pnpm typecheck`, and `pnpm test` for the regular checks; database-backed tests are described below.

For cloud work, keep production values in the separate, gitignored root file `.env.production.local`. Check each script in `package.json` before running it: some explicitly load production credentials, while others load `.env.local`. To deliberately run the ingestion script with production credentials, pass the file explicitly, for example:

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
	--experimental-strip-types \
	--env-file=.env.production.local scripts/ingest.mts
```

That ingestion command writes to the selected database. Confirm the target project before running it; use production for read-only checks unless a production write is explicitly intended. Never print or commit either environment file.

Run `pnpm descriptions:export` to list current AI-generated article descriptions from production. It reads `.env.production.local` directly and writes no database data. The command replaces the local, gitignored `evaluation/ai-generated-descriptions.md` report; the evaluation snapshot is not changed.

## Evaluation scripts

See [spec 006](docs/specs/006-evaluation.md) for the protocol. Check which environment file a script loads (in `package.json`) before running it.

| Command             | Purpose                                                                       |
| ------------------- | ----------------------------------------------------------------------------- |
| `eval:export`       | Export an evaluation snapshot from production (reads `.env.production.local`) |
| `eval:import`       | Import a snapshot into local Supabase (`.env.local`)                          |
| `eval:label`        | LLM relevance labels with the local MTPLX Qwen model; resumable               |
| `eval:agreement`    | Stratified sample for the manual agreement check, and agreement scoring       |
| `eval:judge`        | Manual relevance judging of a CSV (below)                                     |
| `eval:crosslingual` | Cross-lingual Finnish–English pair check                                      |
| `eval:replay`       | Replay test of rankers and baselines against the local database               |
| `eval:freeze`       | Freeze parameters before the one-time test run                                |

## Manual relevance judging

Label an exported agreement CSV interactively, without any API or database access:

```sh
pnpm eval:judge evaluation/agreement/provisional/selection.csv
```

Each record shows its persona, title, and summary. Enter `1`/`y` for relevant,
`0`/`n` for not relevant, `s` to skip, or `q` to quit, followed by Enter.
Each answer is saved immediately; rerunning the command skips existing labels
and resumes blank cells. Only the `relevant` field changes: quoting, line endings,
and all other CSV content are preserved. The CSV must contain `persona_id`,
`persona_description`, `title`, `summary`, and `relevant` columns.

## Codex worktree setup

For remote worktrees, set the Codex local environment setup command to
`sh scripts/setup-worktree.sh` in the desktop app. It installs the locked
dependencies and copies `.env` and `.env.local` from the main checkout when
they exist and are missing in the worktree. Existing files are never replaced;
production credentials are not copied. The tracked `.worktreeinclude` covers
Codex-managed local worktrees, but does not apply to remote worktrees. After
changing the setup command, verify it in a new worktree. The current generated
environment configuration can also be updated through the desktop app.

## Database integration tests

Local Supabase requires a Docker-compatible container runtime. Docker works as
usual. For rootless Podman on Linux, enable its Docker-compatible socket and
point the Supabase CLI to it before starting the stack:

```sh
systemctl --user enable --now podman.socket
export DOCKER_HOST="unix://${XDG_RUNTIME_DIR}/podman/podman.sock"
```

Keep `DOCKER_HOST` set in the shell when running Supabase commands and integration
tests. Other Podman installations may use a different socket address.

Start the local Supabase stack and apply migrations before running the database-backed tests:

```sh
supabase start
supabase db reset
pnpm test:integration
```

`supabase db reset` deletes local database data and auth users before reapplying migrations. The integration command does not reset the database; it verifies that the local Supabase API and, when present, `.env.local` target this project's local ports, obtains test keys from the local CLI process without displaying them, and fails if the tests are skipped. It never targets a linked or hosted project. The ordinary `pnpm test` command remains hermetic and skips the database-backed tests.

CI starts only PostgreSQL, Auth, PostgREST, and Kong. The integration job excludes unused containers and disables Storage and Realtime through environment overrides so their one-shot database initialization jobs are also skipped. It disables local SMTP and Google OAuth because tests create confirmed email/password users through the local Auth admin API. CI opts into Supabase CLI slim images for catalog-pinned services; Kong and one-shot migration images may remain upstream images. Supabase starts in the background while Node and pnpm are configured and dependencies are installed; CI waits for startup to finish before running tests. Fresh startup applies all migrations, including the source seed migration; no additional reset is needed. The full local development stack is unchanged.

## Google sign-in setup

This configures OAuth for spec 002's Google login page and application callback route. The app runs locally at `http://localhost:3001`.

### Google Cloud

1. Select or create a project in [Google Cloud Console](https://console.cloud.google.com/), then open **Google Auth Platform**.
2. Configure **Branding** with the app name and support/developer email. In **Audience**, choose **External**. For local development, keep the publishing status **Testing** and add each permitted Google account under **Test users**; production uses a published app (see [Hosted Supabase Auth](#hosted-supabase-auth)).
3. In **Data Access**, configure only `openid`, `userinfo.email`, and `userinfo.profile`; no additional Google API scopes are needed.
4. In **Clients**, create an OAuth client of type **Web application**. Add `http://localhost:3001` and `http://127.0.0.1:3001` as **Authorized JavaScript origins**.
5. Add `http://localhost:54321/auth/v1/callback` as an **Authorized redirect URI**. This repository uses the default Supabase API port **54321**. For hosted Supabase, also add the exact callback URL shown by that project's Google provider settings, usually `https://<project-ref>.supabase.co/auth/v1/callback`.
6. Store the client ID and secret privately as described below. Never paste the secret into chat, tracked files, or a `NEXT_PUBLIC_` variable. Separate OAuth clients for local and hosted Supabase can be used to keep credentials separate.

### Local Supabase

The Supabase CLI reads `env(...)` references in [supabase/config.toml](supabase/config.toml) from shell variables or a root `.env` file. It does **not** load Next.js's `.env.local`. Create the gitignored root `.env` with just the OAuth values from your local-development Google web client:

```dotenv
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=your-web-client-id.apps.googleusercontent.com
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_SECRET=your-client-secret
```

Do not copy production Supabase credentials into this file or `.env.local`. Keep the app's local Supabase URL and keys in `.env.local`; set `NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321` so browser access works through WSL's localhost forwarding. Restart `pnpm dev` after changing it. Local-only scripts and integration tests also accept this URL; no switching is needed. The variable names are listed in [.env.example](.env.example). Email/password authentication stays enabled for local automated tests and the local-development sign-in form described below.

With Docker or Podman configured as above, apply the auth configuration by starting (or restarting) the local stack:

```sh
supabase stop
supabase start
pnpm dev
```

Stopping without `--no-backup` preserves local data; do not use `supabase db reset` just to change OAuth configuration. CLI startup/status output can contain local keys, so do not paste it into chat or logs. If OAuth credentials are missing, configure them before starting the stack. For database-only automated testing without Google, temporarily supply non-secret placeholder values through the shell; these do not enable real Google sign-in.

Open the app at `http://localhost:3001` and use the same hostname throughout each sign-in attempt; mixing `localhost` and `127.0.0.1` loses the app's PKCE verifier cookie. The configured app callback allowlist covers both hostnames, without wildcards. If you change the app port, update both the Supabase redirect allowlist and the Google client origins.

There are two distinct callbacks:

| Redirect                         | URL                                                                     |
| -------------------------------- | ----------------------------------------------------------------------- |
| Google to local Supabase Auth    | `http://localhost:54321/auth/v1/callback`                               |
| Supabase Auth to the Next.js app | `http://localhost:3001/auth/callback` (or the matching `127.0.0.1` URL) |

Google's authorized redirect URI must be the **Supabase** callback, not the Next.js `/auth/callback`. Leave **Skip nonce check** disabled for the web OAuth flow.

### Hosted Supabase

Local CLI configuration does not configure the hosted project. Perform these steps manually in the intended [Supabase Dashboard](https://supabase.com/dashboard); do not run a remote config push as part of local setup.

1. Confirm the project reference, then open **Authentication > Sign In / Providers > Google**. Enable Google and enter the web client ID and secret for that environment. Keep nonce checking enabled and email required.
2. Copy the provider's displayed callback URL into the matching Google Cloud web client's **Authorized redirect URIs**. It is the hosted Supabase callback, not the local one.
3. For testing the local app against hosted Auth, set **Authentication > URL Configuration > Site URL** to `http://localhost:3001` and add the exact app redirect URLs `http://localhost:3001/auth/callback` and `http://127.0.0.1:3001/auth/callback`. Keep the Google consent screen in **Testing** with explicitly listed test users.
4. Keep hosted app credentials in the ignored `.env.production.local`, separate from local credentials. The normal `pnpm dev` flow uses `.env.local`; do not swap its contents to test hosted Auth. Production deployment and redirect URLs are covered in [Deployment](#deployment).

To verify the setup, visit `/` without a session and check that it shows the guest preview, and that `/liked` redirects back to `/`. A Google user should be able to sign in, return to `/` with a personal feed, and sign out back to the guest view. A Google `redirect_uri_mismatch` error means its registered Supabase callback does not exactly match; a missing PKCE verifier usually means the app hostname changed or its cookie was lost.

References: [Supabase Google Auth](https://supabase.com/docs/guides/auth/social-login/auth-google), [local config and secrets](https://supabase.com/docs/guides/local-development/managing-config), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).

## Local email/password sign-in

For integrated browsers that cannot complete Google OAuth, use a local Supabase account instead:

1. Start local Supabase and confirm `.env.local` uses `NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321` with the matching local anon key. Do not use hosted credentials.
2. Open local Supabase Studio at `http://localhost:54323`. Under **Authentication > Users**, choose **Add user > Create new user**, enter a development-only email and password, and enable **Auto Confirm User**. Do not reuse a real account's password.
3. Run `pnpm dev` and open `http://localhost:3001/login`. Enter those credentials under **Local sign-in**. No email delivery or Google OAuth is required; the normal Supabase cookie session and RLS still apply.

The form and its server action are enabled only when `NODE_ENV=development` and the configured Supabase URL uses HTTP/HTTPS with an exact loopback hostname (`localhost`, `127.0.0.1`, or `[::1]`). Production builds and development against hosted Supabase do not offer password sign-in. There is no password signup UI or auth bypass, and no new environment variables are required. Resetting the local database removes this account, so recreate it in Studio after a reset.

## Deployment

### Application access

Visitors can sign in with Google or start an anonymous trial; no invitation or email provisioning is required. Trials are tied to the browser session and scheduled for deletion 30 days after creation unless Google is connected first. Signed-out visitors see only a cached guest preview of recent public item metadata ([spec 008](docs/specs/008-guest-feed-preview.md)); everything else requires authentication. Shared content is read-only for authenticated users, and feedback remains private to its owner through database RLS. Browsing and feedback do not trigger OpenAI calls; ingestion AI work is shared across users. Natural-language preference requests and semantic search have separate per-user limits.

Admins can use the three-dot menu beside a source on **Preferences → Sources** to generate its description, deactivate it, or remove it permanently. Deactivation is reversible and retains user data; removal deletes the source's ingested items and associated user data for everyone after confirmation. Deactivated sources appear separately on that page with a Restore action. These actions affect the currently configured Supabase project.

The removal migration drops `allowed_users` and removes its policy and RPC checks. It temporarily retains `is_allowed()` as an authenticated identity check so the previously deployed app continues working when migrations arrive before the new app. The new app does not call it. Remove this compatibility function only in a later migration after the new app is deployed.

### Hosted Supabase Auth

In the hosted Supabase Dashboard, verify the project before changing settings:

- Enable Google as the only permanent sign-in provider; disable Email, including public email/password sign-up.
- Enable anonymous sign-ins and **Allow manual linking** so visitors can start a trial and connect Google. The local equivalents are enabled in `supabase/config.toml`.
- Set the Site URL to the production Vercel URL.
- Allow the production app callback and `http://localhost:3001/auth/callback` as redirect URLs.
- For open Google sign-in, publish the Google OAuth app with an External audience to Production in Google Auth Platform. Testing mode still limits sign-in to Google's configured test users, even though the application no longer has an allowlist. Complete any Google verification requirements shown for the configured scopes.
- Confirm the Supabase GitHub integration targets this repository and `main`, and that its migration history includes the latest committed migrations.
- Verify a direct email sign-up request to the hosted Auth API is rejected.

### Vercel and GitHub Actions

Configure these public variables in the Vercel production environment:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Scope the scheduled ingestion credentials to server-side Production use as described in [spec 016](docs/specs/016-vercel-scheduled-ingestion.md).

Link the Vercel project to this GitHub repository, track `main` in the Production environment, and enable automatic production domain assignment. Under Deployment Checks, require the GitHub check **Production CI gate**. Each push to `main` starts a Vercel production build and runs GitHub Actions in parallel. Vercel assigns the production domains after the build is ready and both CI jobs have passed for that commit. Git deployments are limited to `main`, and other pushes and pull requests that run CI keep the local build check. Protect deployment URLs that are reachable before production promotion. [Vercel Deployment Checks](https://vercel.com/docs/deployment-checks#github-checks)

The manual GitHub Actions ingestion fallback uses these repository secrets:

- `NEXT_PUBLIC_SUPABASE_URL` (scheduled ingestion)
- `SUPABASE_SERVICE_ROLE_KEY` (scheduled ingestion)
- `OPENAI_API_KEY` (scheduled ingestion)

### Migrations and rollback

The Supabase GitHub integration applies migrations on pushes to `main`, independently of the application deployment. Before pushing a migration, run `supabase db reset` and `pnpm test:integration` locally; integration tests must pass with zero skipped. Keep migrations backward-compatible with the deployed application. Never edit an applied migration.

To roll back application behavior, revert the responsible commit and push to `main`. Vercel releases the reverted build after the production CI gate passes. Treat database changes as forward-only: correct an applied migration with a new migration rather than trying to reverse or edit migration history. Confirm the application and database remain compatible before deploying either side.
