# CENSE

CENSE helps students choose a first credit card with clear, personalized guidance, understand their spending, and build healthy credit habits afterward.

**Demo platform: the mobile-first web app.** The native iOS target is a buildable SwiftUI shell; it does not yet implement the web app’s flows.

## For judges: start here

Cense is built by our student team as a course project. If you are reading this repository to see how we work, the process is as much the point as the code, and all of it is in the open here:

- **Every change went through a pull request.** 166 opened, 136 merged as of Dec 3. Each one says what it changed, what was walked through as a student, and which AI tool helped and what a person checked. [Merged pull requests](https://github.com/ithlambelle/cense/pulls?q=is%3Apr+is%3Amerged).
- **Every pull request is reviewed by a teammate who did not write it,** and the review threads stay on the pull request. Good ones to read: [#157](https://github.com/ithlambelle/cense/pull/157) (four review findings fixed before merge), [#169](https://github.com/ithlambelle/cense/pull/169) (card data audited against each issuer's own page), [#148](https://github.com/ithlambelle/cense/pull/148) (fixes from walking the app as five student personas), [#146](https://github.com/ithlambelle/cense/pull/146) and [#150](https://github.com/ithlambelle/cense/pull/150) (fixes from our testathon).
- **Five checks run on every pull request:** `web` (typecheck, lint, about 2,470 unit tests), `e2e` (38 Playwright journey files, run as a student against a local Supabase stack, with stand-ins for Plaid and Claude), `api-contract` (the OpenAPI contract), `secret-scan` and `ios`. 26 database test files check row level security and that disconnecting a bank empties every bank table.
- **A screen is done when someone used it as a student,** not when it compiles. The rule and the Oct 24 bugs that led to it are in [CONTRIBUTING.md, Testing a screen change](CONTRIBUTING.md#testing-a-screen-change).
- **Card facts come from the issuers.** Every rate and bonus cites the issuer's page and the date it was read, and a weekly job re-reads all of them ([docs/card-data.md](docs/card-data.md)).
- **AI use is disclosed.** The team uses Claude Code throughout; the [AI usage log](docs/ai-usage-log.md) and each pull request's "AI use" section say what it did and what a person checked.

How the work is organized, from story to merge: [CONTRIBUTING.md](CONTRIBUTING.md). Stories and sprints live in our Notion backlog; each story has a GitHub issue.

### Where things stand: December 3, 2026

This describes code on `main` at `517a842`. A merged feature still needs its environment variables and database migrations applied on the deployment being shown.

| Area | Current scope |
| --- | --- |
| Credit guidance | Quiz, card matches with reasons (fit rules v1.4), card pages, preapproval and apply links to each issuer, application tracking and reminders. Card data covers 53 cards. |
| Bank findings | After a student links a bank, Penny reads it and asks "Looks right?" (#137, #156). Two years of history are requested at link (#134) and kept while the bank stays linked (#135); the other party and city are saved (#136). Bank OAuth returns and signed notices are in (#157). |
| Goals and next step | A student picks a goal and gets a plan that sets money aside for it (#147); Home shows one next step chosen by priority rules (#152). |
| Home and setup | Coming up, safe to spend, applied and approved card status, reminders, and the fixes from the persona walks (#148). |
| Penny | Checked education answers, and optional typed questions routed to vetted content (needs server configuration). Animated Penny and lesson illustrations are in review (#160, #163, #164, #170). |
| Still open | Application check-ins (#153), card matching v1.5 (#155), consent wording for two years of history (#168), rules wording (#171). |
| Native iOS | Placeholder shell only; a successful simulator build does not establish product parity. |

Screenshots of the demo flow, larger-component refactoring and native iOS feature work remain outstanding review items.

## Repository layout

- `web/` — Next.js 16, TypeScript, Tailwind CSS, shadcn/ui, Zod, and Supabase
- `ios/` — native SwiftUI app shell
- `api/openapi.yaml` — shared REST contract for web and iOS clients
- `tokens.json` — shared design tokens for both platforms

## Architecture

### Stack

| Layer | Choice |
| --- | --- |
| Frontend | Next.js 16 and TypeScript, styled with Tailwind CSS. Mobile-first web app that can be installed to the Home Screen. The native SwiftUI target is currently a placeholder; sharing this API is planned. |
| Backend | TypeScript on Node.js. Next.js route handlers under `/api/v1`, described by `api/openapi.yaml`. Business rules run on the server only. The reminder job runs once a day on Vercel Cron (see Reminder emails below). |
| Database | Supabase Postgres. Schema changes only through SQL migrations in this repo. Row level security on every table that holds user data. |
| Auth | Supabase Auth with Google and an emailed sign-in code (6 digits, or 8 once the hosted setting is raised), plus optional password sign-in. Sign in with Apple is added later. |
| Hosting | Vercel. Every pull request gets a preview deployment; `main` is production. |
| Email | Resend, for sign-in codes and reminders. |
| Analytics and errors | PostHog, with pseudonymous IDs. |
| Testing and CI | Vitest for unit and integration tests, Playwright for end-to-end journey tests run locally, GitHub Actions on every pull request. |

### Diagram

Solid boxes describe implemented web components; dashed boxes describe planned native iOS and push components. This is a code architecture diagram, not a deployment-status claim.

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 80, "rankSpacing": 60}}}%%
flowchart TB
    student(["Student, 18 to 21<br/>phone first"])

    subgraph FE["1. Frontend"]
        web["Web app<br/>Next.js + TypeScript<br/>mobile first, installable to Home Screen"]
        ios["iOS shell, planned client<br/>Swift and SwiftUI<br/>API integration not implemented"]
    end

    subgraph BE["2. Backend: Next.js route handlers on Vercel"]
        api["REST API /api/v1<br/>TypeScript route handlers<br/>OpenAPI contract"]
        authz["Authorization<br/>checked in server code on every request"]
        rules["Rules engine<br/>eligibility, ranking and fit tiers<br/>runs on the server only"]
        remind["Reminder jobs<br/>each reminder sent once"]
        notify["notify()<br/>email now, push at MVP2"]
        cron["Vercel Cron, once a day"]
    end

    subgraph DATA["3. Data"]
        cards["Card dataset<br/>typed files in the repo"]
        db[("Supabase Postgres<br/>system of record")]
        auth["Supabase Auth<br/>Google and email code sign-in"]
    end

    subgraph EXT["4. External services"]
        resend["Resend<br/>sign-in codes and reminder emails"]
        posthog["PostHog<br/>product analytics and error tracking"]
        issuers["Card issuers<br/>preapproval check and application"]
        plaid["Plaid<br/>linked bank data"]
        apns["Apple Push, planned<br/>iOS notifications"]
        ai["Anthropic Claude<br/>question router over vetted content"]
    end

    subgraph OPS["Build and operations"]
        github["GitHub<br/>pull request review + CI checks<br/>merges to main deploy to Vercel"]
    end

    student --> web
    student -.-> ios
    web -->|"sign in"| auth
    ios -.->|"sign in"| auth
    web -->|"HTTPS + sign-in token"| api
    ios -.-> api
    api --> authz
    authz --> rules
    authz --> remind
    cron --> api
    cards -->|"card facts"| rules
    rules --> db
    remind -->|"finds what is due"| db
    remind --> notify
    auth -->|"sign-in codes"| resend
    notify -->|"reminder emails"| resend
    notify -.->|"push"| apns
    api -->|"links out"| issuers
    api -->|"copies of events"| posthog
    api --> plaid
    api --> ai
    github --> BE

    classDef later stroke-dasharray: 6 4
    class ios,apns later
```

### External services

| Service | What we use it for | Configuration / scope |
| --- | --- | --- |
| Supabase | Postgres database and sign-in | MVP1 |
| Vercel | Hosting, preview deployments, scheduled jobs | MVP1 |
| Resend | Sign-in codes and reminder emails | MVP1 |
| PostHog | Product analytics and error tracking | MVP1 |
| Google OAuth | "Sign in with Google" through Supabase Auth | MVP1 |
| Card issuer websites | Links out to each issuer's own preapproval check and application. No API; Cense never submits an application. | MVP1 |
| GitHub Actions | CI checks on every pull request | MVP1 |
| Plaid | Linked balances and stored transactions for bank findings and safe to spend | Sandbox test banks, or a separately configured and restricted real-bank pilot; see Production pilot. |
| Apple Push Notification service | Planned iOS notifications | Not implemented in the native shell. |
| Anthropic Claude | Routing typed questions to vetted content. It never makes the card recommendation. | Optional server configuration; checked tapped answers work without a model key. |

### Environments

| Environment | Where it runs | Database |
| --- | --- | --- |
| Local | Your laptop, `npm run dev` | Supabase dev project |
| Preview | Vercel, one per pull request | Supabase dev project |
| Production | Vercel, from `main` | Supabase production project; hosted configuration is managed separately |

### Technical risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Google sign-in may not work inside the app once it is saved to the iPhone Home Screen. An installed web app keeps its own storage, separate from Safari, and redirect-based sign-in has reported failures there. | The emailed sign-in code works in that setting and is always offered. Google sign-in is tested on a real iPhone, in Safari and from the Home Screen, before MVP1. |
| A signed-in user can reach Supabase's data API directly, without going through our server. | Row level security on every table that holds user data, plus a test in CI (`web/e2e/cross-student.spec.ts`) that signs in as two students and proves neither can read or change the other's records, through the API or straight to the database. Narrowing the default table grants to what the API uses is still open. |
| Card terms and links go stale, so a recommendation could rest on old facts. | Card data lives in typed files in this repo, each card with a last-verified date. It is validated in CI and changes only through a reviewed pull request. |
| The reminder job could send a reminder twice, or stop without anyone noticing. | Each reminder is claimed once by a unique key, so a rerun cannot send it again. Each run pings a Healthchecks.io check (`REMINDER_HEARTBEAT_URL`), which emails the team when a send fails or a day passes with no run (see Reminder emails). With the variable unset, nothing alerts. |

### Mentor feedback on the stack

Comments from our mentors on Oct 5, 2026, and what we did with each.

| Mentor | Comment | What we did |
| --- | --- | --- |
| Steven (Slack) | The diagram showed no backend | Redrew it to show the route handlers, rules and reminder jobs. |
| Steven (Slack) | Had you considered Flutter | Staying with Next.js and eventually SwiftUI for higher quality UX at the cost of managing multiple languages and temporarily excluding Android. |
| Steven (meeting) | Wants more backend detail: monolith or microservices, tiers | Diagram to be refined. Workshop meeting with mentors to be scheduled to improve specificity. |
| Kumar (meeting) | Vercel plus Supabase is right for an MVP; moving to AWS later is common | No change. |

## Local setup

Use **Node.js 24.x**, the same supported major as CI. The repository-root `.nvmrc` selects that major; CI reads the same file. Patch releases remain eligible within 24.x. This is a major-version pin, not an exact patch pin.

```bash
# From the repository root, if using nvm:
nvm install
nvm use
cd web
cp .env.example .env.local
npm ci
# Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
# in .env.local for your local stack or an authorized development project.
npm run dev
```

**The full app requires configured Supabase authentication and a migrated database.** Copying `.env.example` alone does not produce a working signed-in demo. Students need a Cense sign-in to save their quiz, cards and budget. Email delivery or the local Mailpit inbox is needed for email-code sign-in; Google sign-in requires an enabled provider and registered redirect URLs.

A real bank login is a separate requirement: it is not needed to exercise the Plaid Sandbox flow. Sandbox uses test credentials such as `user_good` / `pass_good`; a real-bank pilot uses Plaid Link, whose frame handles the bank sign-in rather than a Cense form. The application still needs its own Supabase and, for bank features, Plaid configuration. The variables and rollout prerequisites are documented below and in `web/.env.example`.

The October 4 setup report used Node 25.1.0 and describes an earlier starter. It is historical evidence, not validation of the current app or these instructions. Use current hosted CI and the local-stack journey instructions below for present-day checks.

### Run the app and journey tests locally

The journey tests (Playwright) and the seed script run against a local Supabase stack, never a hosted project. They need Docker. CI runs the same tests on every pull request (the `e2e` job in `.github/workflows/ci.yml`), so a pull request is green only when they pass.

The stack's config is `supabase/config.toml` (migrations from `supabase/migrations`, sign-in emails that show the code, Mailpit at http://127.0.0.1:54324). From the repo root:

```bash
npx supabase start        # first run pulls the Docker images
npx supabase status       # copy the API URL and publishable key into web/.env.local
npx supabase test db      # the reminder rules, tested in the database (supabase/tests/database)
cd web
# the app on http://localhost:3300, with Ask Penny's typed questions sent to the
# stand-in Claude server the tests start (or: npm run build, then the same
# variables before npx next start -p 3300, as CI does)
ANTHROPIC_API_KEY=e2e-placeholder ANTHROPIC_BASE_URL=http://127.0.0.1:3599 npm run dev:local
npm run seed:local        # optional: six test students, one per Home state
npm run e2e               # in a second terminal, with the app still running
```

The reminder job's journey test (`web/e2e/reminder-job.spec.ts`) calls the cron route, so the app needs the job's variables, pointed at the stand-in email server the test starts on :3598 instead of Resend. Start the app with them, as CI does:

```bash
CRON_SECRET=e2e-cron-secret SUPABASE_SERVICE_ROLE_KEY=<service_role key from npx supabase status> RESEND_API_KEY=e2e-placeholder RESEND_BASE_URL=http://127.0.0.1:3598 REMINDER_FROM_EMAIL="Cense <reminders@example.test>" APP_BASE_URL=http://localhost:3300 REMINDER_UNSUBSCRIBE_SECRET=e2e-unsubscribe-secret REMINDER_HEARTBEAT_URL=http://127.0.0.1:3598/heartbeat npx next start -p 3300
```

and run the tests with `E2E_CRON_SECRET=e2e-cron-secret`. Without it, that one test is skipped locally (never in CI).

Every pull request that changes a screen adds or updates a journey test that does what a student does: use each control, reload to check it saved, and follow every link to where it should go. A failed run keeps its report and traces as the `playwright-report` artifact; open a trace with `npx playwright show-trace`.

`.env.local` needs `NEXT_PUBLIC_SUPABASE_URL` (the API URL, `http://127.0.0.1:54321`) and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. The optional variables the tests and seed script read are listed in `.env.example`.

Set the two `ANTHROPIC_` variables on the command line as above. They also work in `.env.local`, but a value already in your shell wins over that file (an AI coding tool's shell may set `ANTHROPIC_BASE_URL`), and then Penny's questions go to the real API with a fake key. Without them Penny's tapped questions still work but there is no field to type a question, so the Ask Penny journeys fail.

Product analytics (PostHog) is off unless `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` is set, so local runs, tests and CI send nothing. With it set, the browser sends events to `/rx` on the app's own origin, which `web/next.config.ts` forwards to PostHog (US region); `web/src/proxy.ts` passes on only an allowlist of headers, so session cookies never leave. Every event is defined in `web/src/lib/analytics-catalog.ts` and sent with `track()` from `web/src/lib/analytics.ts`, which rejects anything not in the catalog; the readable tracking plan is [docs/analytics-events.md](docs/analytics-events.md), generated with `npm run analytics:docs`. Addresses lose everything after "?" before sending, and text that restates a student's answers or card status carries the `ph-sensitive` class, which masks it in session replay and keeps it out of autocapture. Team accounts listed in `INTERNAL_STUDENT_IDS` are marked `is_internal`.

Every page has a Content Security Policy with a fresh nonce per response (`web/src/lib/security/csp.ts`, set in `web/src/proxy.ts`): only the scripts Next.js sends with that nonce, and the scripts they load (Plaid Link, PostHog's replay and error scripts), can run, so an injected script cannot. This makes every page render per request (the root layout calls `connection()`). In production and locally the script rule, plugins, `<base>`, form targets and framing are enforced; the allowlists for requests, frames, images, fonts and styles (the app itself, `cdn.plaid.com`, Plaid's API hosts) are report-only. On Vercel previews (`VERCEL_ENV=preview`) the script rule is report-only too, so Vercel's toolbar still loads. API routes get no page policy (the unsubscribe page sets its own); images and `/_next/static` get `frame-ancestors 'none'` from `web/next.config.ts`. Browsers send breaches to `POST /api/v1/csp-report`, which logs one `csp_violation` line with the rule, the blocked origin and the page path (never a query string). To check a preview: `curl -sI <preview URL>/sign-in` shows a `content-security-policy-report-only` header with `script-src 'nonce-...'` and a `content-security-policy` header without `script-src`; then walk Safe to spend's connect step (real Plaid sandbox Link) and a few screens with analytics on, with the browser console open. Any `[Report Only]` line not about vercel.live or vercel.com is a gap, and also shows as `csp_violation` in the deployment's logs. With none, set `ENFORCE_FULL_POLICY` to true. A new third-party script, frame or API host must be added in `csp.ts`; `web/e2e/content-security-policy.spec.ts` fails on any breach. Zod runs jitless in the browser (`web/src/lib/zod-jitless.ts`) because the policy allows no eval.

Error tracking uses the same PostHog project and the same token, so it is off wherever analytics is. In the browser it catches errors nothing handled and errors a screen catches through `reportError()` (`web/src/lib/report-error.ts`); on the server, `web/src/instrumentation.ts` sends any route or page that throws, with the route's file path and method only, never its address, headers or a student id. Alerts for new issues are set in PostHog (S51).

A student can turn analytics and session recordings off with the Analytics switch on Security and privacy (`/settings/privacy`). It is saved to their profile (`profiles.analytics_opted_out_at`), so it follows them to every device, and applied with PostHog's own opt-out; a browser that sends Global Privacy Control or Do Not Track is opted out whatever the switch says (`respect_dnt`).

## Google sign-in that names Cense

With Supabase's own Google flow, Google's account chooser says "to continue to `<project>.supabase.co`", because Google hands the student back to Supabase. When `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` are set, Google hands them back to `/api/v1/auth/google/callback` on our own address instead (`web/src/lib/auth/google.ts`), and the chooser says "to continue to censefinance.com". The callback signs in with `signInWithIdToken`, so it is the same Supabase account and session as before. This runs only on `www.censefinance.com` and `censefinance.com`, the addresses registered with Google. Anywhere else (previews, the `vercel.app` alias), and whenever the two variables are unset, the app keeps Supabase's flow.

To turn it on (Ben, about 10 minutes, no cost):

1. Supabase dashboard, Authentication, Sign In / Providers, Google: note the Client ID there.
2. Google Cloud console, Google Auth Platform, Branding: under Authorized domains, add `censefinance.com` if it is not there (Google will not save a redirect URI on a domain missing from this list).
3. Google Cloud console, APIs & Services, Credentials, the OAuth 2.0 client with that Client ID: under Authorized redirect URIs, add `https://www.censefinance.com/api/v1/auth/google/callback` and `https://censefinance.com/api/v1/auth/google/callback`. Keep the `supabase.co` one. Then Add secret and copy the new client secret (Google shows it once). The secret Supabase already has keeps working.
4. Vercel, Project Settings, Environment Variables, Production only: `GOOGLE_OAUTH_CLIENT_ID` (that Client ID) and `GOOGLE_OAUTH_CLIENT_SECRET` (the new secret, marked Sensitive). Redeploy.
5. Sign in with Google on the live site: the chooser should say censefinance.com, and you should land signed in to your usual account.

To show the name "Cense" and its logo instead of the domain: Google Auth Platform, Branding: app name Cense, the logo, home page and privacy policy links, with `censefinance.com` verified in Google Search Console. Then submit it for brand verification, which Google says takes a few business days.

If the Google client in step 3 is not the one Supabase uses, add its Client ID to the Supabase Google provider's Client IDs (comma-separated) first, or Supabase refuses its tokens. To turn it off, delete the two variables and redeploy.

## Deleting an account

Delete my account on Security and privacy deletes, at once: the student's PostHog person with its events and recordings (`DELETE_ANALYTICS_HISTORY` in `web/src/lib/account-deletion.ts`, decision S28; PostHog removes the person, usually within minutes, and the events later, in a batch it runs at quiet times, weekends on PostHog Cloud: https://posthog.com/docs/privacy/data-deletion), then their sign-in record, which deletes every row tied to them through `on delete cascade`, then their session. Three things outlive the account:

- **Daily limit counts** for typed Penny questions and confirmation emails (`penny_asks`, `confirmation_email_sends`) keep only the student's id and a time, so deleting an account cannot reset a limit. A count is deleted once it is two days old, by the next claim or by the daily reminders job (`purge_old_quota_rows()`, `20261117110000_security_quotas.sql`), even when nobody asks or saves.
- **Sign-in attempt records** (`auth_throttle_events`, for the sign-in limits) hold no student id: only an HMAC-SHA256, keyed with `AUTH_THROTTLE_KEY` (which the database never holds), of the email, of the email and IP, or of the IP, with the time. The same daily job deletes them once they are a day old (`20261119090000_purge_auth_attempts.sql`).
- **A linked bank's encrypted Plaid token.** A trigger on the sign-in record first copies it, with its Plaid item id and the student's id, into the private `plaid.account_cleanup` queue (no name, email or bank data). The daily reminders job removes the bank link at Plaid, then deletes that row, so deletion never waits on Plaid. Plaid errors and missing Plaid settings are retried every day, with no limit. A token that fails to open with the configured key five times in a row is given up: the row is kept, encrypted, with no end date, and never tried again until someone fixes the key and resets it (`20261117110000_security_quotas.sql`, part 2; steps in `api/data-contract.md`).

The daily job runs once a day in the 13:00 UTC hour, at any point in that hour, so two runs can be up to 25 hours apart. On days it runs, a limit count is gone within 3 days and 1 hour (2 days plus up to 25 hours) and a sign-in attempt record within 2 days and 1 hour (1 day plus up to 25 hours).

If a setting is missing, the cleanup migration is not applied (the route answers 503), or a step fails, nothing of the account is deleted and the student can try again. On Vercel Production it needs `SUPABASE_SERVICE_ROLE_KEY`, `POSTHOG_PERSONAL_API_KEY` (only the `person:write` scope) and `POSTHOG_PROJECT_ID` (see `web/.env.example`); the cleanup uses the Plaid settings and `PLAID_TOKEN_KEY` already set for safe to spend.

- Before rolling back the cleanup queue, run `supabase/rollbacks/20261118200000_disconnect_never_blocked.down.sql` first, so Disconnect stops queueing.
- To roll back, first revert the app to synchronous unlink, then run `supabase/rollbacks/20261109160000_plaid_account_cleanup.down.sql`. It locks account deletion and refuses to remove anything while the cleanup queue contains a token. Drain it first; never discard queued tokens.
- `supabase/migrations/20261109160000_plaid_account_cleanup.sql` was applied by hand in the Supabase SQL editor: production got it on 2026-11-09, before the code that calls it, and cense-preview on 2026-11-18. Merged without it, Delete my account answers 503.

## Reminder emails

Vercel Cron calls `GET /api/v1/cron/reminders` once a day at 13:00 UTC (`web/vercel.json`; the Hobby plan runs it at some point in that hour, so 8:00 to 10:00 Eastern). The job schedules every card's next reminders, claims the ones due today, at most one per student, sends each through Resend's API and marks it sent. A failed send is tried again the next day, 3 times at most. Each email has one button, Open Cense, which opens Updates (`/updates`), where every sent reminder is also a card the student can act on, snooze or dismiss for the billing cycle; the same run raises the one in-app follow-up 2 days after a statement closes if it was not marked paid. Every email links to Reminder settings (`/settings/reminders`) and has an unsubscribe link and the one-click `List-Unsubscribe` headers. Rules and functions: [api/data-contract.md](api/data-contract.md).

Before it can run:

- Yunho applies `supabase/migrations/20261024220000_reminder_sender.sql` by hand in the Supabase SQL editor, after the reminders migration, then `20261025200000_reminder_fixes.sql`. To undo the last one, run `supabase/rollbacks/20261025200000_reminder_fixes.down.sql` the same way (`supabase/rollbacks` is never run on its own).
- Ben or Mabelle adds these on Vercel (Project Settings, Environment Variables, Production), then redeploys:

| Variable | Where it comes from |
| --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase dashboard, Project Settings, API keys, service_role. Ben or Yunho pastes it in; never in Slack. Also turns on the sign-in limits (`claim_auth_attempt_hashed`, with `AUTH_THROTTLE_KEY`): without it, Production refuses code and password sign-ins. Add it to Preview too, with the preview project's key, so the limits apply there. |
| `AUTH_THROTTLE_KEY` | `openssl rand -hex 32`, a different value for Production and Preview, marked Sensitive. Keys the sign-in limit records (HMAC-SHA256), so the database holds no email, IP or matchable hash (`claim_auth_attempt_hashed`). Production and Preview (unlike the rows above). Set it before the code that needs it deploys: without it, Production refuses code and password sign-ins and logs `auth_throttle_not_configured`. Rotating it restarts the counts and needs a redeploy, like any variable. Order: Sign-in limit key, below. |
| `CRON_SECRET` | Any long random string (`openssl rand -hex 32`). Vercel sends it with each cron call. |
| `RESEND_API_KEY` | Resend dashboard (Ben), API Keys, sending access for `send.censefinance.com`. |
| `REMINDER_FROM_EMAIL` | `Cense <reminders@send.censefinance.com>` |
| `REMINDER_UNSUBSCRIBE_SECRET` | Any long random string. Changing it breaks the unsubscribe links already sent. |
| `APP_BASE_URL` | The app's public address, for the links in the emails (reminders, and the password reset and sign-in emails): `https://censefinance.com`. On Production, without it no reset email is sent. |
| `REMINDER_HEARTBEAT_URL` | Optional, the alert (below). The check's ping URL, `https://hc-ping.com/<uuid>`. |
| `PLAID_CLEANUP_HEARTBEAT_URL` | Optional separate Healthchecks.io ping URL for Plaid cleanup. Create a daily check with grace time like the reminder check. Cleanup failures and a queue not drained within its request budget fail this check only; unset, no cleanup alert is sent. |

### Sign-in limit key, in order

1. Paste `supabase/migrations/20261121210000_keyed_auth_throttle.sql` and `supabase/migrations/20261126150100_sign_in_code_checks.sql` (cense-preview, then production). Harmless on their own: the deployed code does not call them yet. Code that calls `auth_code_check` refuses every code check (503) until the second one is in.
2. Set `AUTH_THROTTLE_KEY` on Production and Preview, then deploy the code that calls `claim_auth_attempt_hashed`.
3. Once that deploy is live, paste `supabase/migrations/20261121210100_retire_unkeyed_auth_throttle.sql`. On cense-preview, first rebase or merge every open branch onto this change: a preview still on the old code refuses code and password sign-ins once the retire step is in.

Rolling back after step 3: run `supabase/rollbacks/20261121210100_retire_unkeyed_auth_throttle.down.sql` first, then roll back the app (Vercel Instant Rollback included), then `supabase/rollbacks/20261121210000_keyed_auth_throttle.down.sql` and `supabase/rollbacks/20261126150100_sign_in_code_checks.down.sql`.

### Supabase Auth settings (Ben, in the Supabase dashboard)

The app's code limits (`auth_code_check`) cover only the app's own routes. Anyone can call Supabase Auth's `/auth/v1/verify` directly with the public key. The guards there are a longer code and a short expiry (steps 1 and 3), not a tighter rate limit (step 2). These settings are not in this repo; `supabase/config.toml` holds only the local values.

1. Authentication > Sign In / Providers > Email > **Email OTP expiration**: `600` seconds (hosted default 3600). Local key: `[auth.email] otp_expiry = 600`. It also sets how long reset links last, which the reset screen already assumes is 10 minutes.
2. Authentication > Rate Limits > **Verification requests** (`/auth/v1/verify`, per IP, per 5 minutes; hosted default 30): keep 30, or raise it. Never lower it. The app checks codes from its server with the publishable key, so Supabase sees Vercel's addresses, shared by every student, and a low number would lock students out in a busy moment. When it does refuse, the app answers "Too many sign-ins right now. Try again in a minute." and the check costs the student none of their 5 tries. Local key: `[auth.rate_limit] token_verifications`; Management API `rate_limit_verify`. A later improvement, not a step now: Supabase can count the student's own address if the server sends it in `Sb-Forwarded-For`, which needs a secret key on those calls and `security_sb_forwarded_for_enabled` on the project.
3. **Email OTP length** `8` (local key `[auth.email] otp_length`, the same Email panel), any time after this code is deployed: the code box and both verify routes take 6 or 8 digits (`web/src/lib/auth/email-code.ts`), and no screen says how many. Before deploying it, the hosted 6-digit length must stay. If the hosted email templates were edited in the dashboard, check they do not say "6-digit" (the repo's `supabase/templates/code.html` shows only the code).

To run it by hand: `curl -H "Authorization: Bearer $CRON_SECRET" https://<app>/api/v1/cron/reminders`. It answers with counts only: `claimed`, `sent`, `failed`, `unconfirmed` (sent but not marked), `deferred` (out of time, sent next run) and `abandoned` (failed for the third time, never tried again). Running it again the same day does not retry a failed send; that waits for the next day.

### Alert when the job fails or stops

Every run the job accepts pings `REMINDER_HEARTBEAT_URL`: `/start` as it begins, the URL itself when nothing failed, `/fail` when a send failed, an email was sent but not marked, or the job could not run (a missing variable, the database). The ping's body is the run's counts or the error's name, never anything about a student. A run refused for a wrong `CRON_SECRET` pings nothing, so a missing secret shows up as a missed run.

Healthchecks.io is the default (its free Hobbyist plan monitors 20 jobs). To set it up (Ben, about 5 minutes):

1. Sign up at healthchecks.io with the team's shared account, not a BU address.
2. Add a check named `cense reminders`. Schedule: Simple, Period 1 day, Grace 2 hours (Vercel Hobby fires the cron at any point in the 13:00 UTC hour, so two runs can be up to 25 hours apart).
3. Integrations: email, to the people who should hear about it.
4. Copy the check's ping URL into `REMINDER_HEARTBEAT_URL` on Vercel (Production only), then redeploy.
5. Run the job by hand once (above) and check the check turns green.

Another service that takes a ping URL with `/start` and `/fail` works the same way. With the variable unset, nothing is pinged and nothing alerts.

## Ask Penny

Learn (`/learn`) has Penny's starter questions, four topic pages and Ask Penny (`/learn/penny`). Decisions: S34 in the decision log, Ben's build choices of Oct 25.

- **Tapped questions** (starters, topic pages, Penny's suggestions) show a checked answer exactly as written in `web/src/lib/penny/answers.ts`. No model call: instant, free, no limit. Each answer was read against the official page it cites; change one only after re-reading its source.
- **Typed questions** go to `POST /api/v1/penny`. Emails, phone, card and account numbers and SSNs are removed first, then Claude Sonnet 5.5 (low effort) picks the checked answer that fits, or declines: advice (the frame's fixed reply), off topic, or no checked answer yet, each with two questions Penny can answer. A crisis gets the 988 line, with Call 988 and Text 988 links: the phone checks for one before anything is sent (so it also works offline, signed out or at the limit), and the server checks again before any limit or model call (`web/src/lib/penny/crisis.ts`). The source shown is always the checked answer's. What the student reads is Ben's call (D8, `TYPED_ANSWERS` in `web/src/lib/penny/ask.ts`, set to `"checked"` for MVP2 on Oct 27): the student reads the picked answer word for word, as for a tapped question. With `"rephrased"` the model would say it in the student's terms, and the reply would fall back to the answer as written when it adds a number (digits or words), a link, a card name, "should", "approved", "guarantee", an investment word, or a sentence the answer does not back (`web/src/lib/penny/guards.ts`). `npm run penny:eval` prints every rephrased reply to read before that is turned on.
- **Nothing about a question is stored.** `penny_asks` (migration `20261025160000_penny_asks.sql`) keeps who and when, for the limits: 20 typed questions per student and 300 across all students in any 24 hours, checked by `claim_penny_ask()`, which only the server can call (with the service role, for the student in the session; `SUPABASE_SERVICE_ROLE_KEY` must be set wherever typed questions should work). A row is deleted once it is two days old, by the next claim or by the daily reminders job, so none stays more than 3 days and 1 hour on days the job runs (see Deleting an account).
- **Test set:** 165 questions in `web/src/lib/penny/test-set.ts`. The parts that need no model run in `npm run check`; `npm run penny:eval` asks the real model all of them (about 50 cents a run), and the `Penny eval` workflow runs it when Penny's files change, after a reviewer approves the run (below).

Before typed questions work in production:

- Yunho applies `supabase/migrations/20261025160000_penny_asks.sql` in the Supabase SQL editor, then `20261117110000_security_quotas.sql`, which makes the claim service role only.
- `SUPABASE_SERVICE_ROLE_KEY` is set on Vercel wherever typed questions should work (Production, and Preview with the preview project's key if pull request previews should answer them). Without it the server cannot claim a question and answers 503 `penny_unavailable`.
- The repository owner sets up the `penny-eval` environment once, since that workflow runs a pull request's own code with a real key (Settings, Environments, New environment, name `penny-eval`): tick Required reviewers and add the owner (and Ben, so the owner's own pull requests can be approved by someone else), tick Prevent self-review, leave Allow administrators to bypass unticked, leave Deployment branches and tags at No restriction (pull request runs need it), and add the environment secret `ANTHROPIC_API_KEY`. Then delete any repository secret named `ANTHROPIC_API_KEY` (Settings, Secrets and variables, Actions): a repository secret can be read by any workflow on any branch, so it would undo the gate. Before approving a run, read the pull request's whole diff, `package.json` and workflow files included.
- Ben adds `ANTHROPIC_API_KEY` on Vercel (Project Settings, Environment Variables, Production, and Preview only if pull request previews should answer typed questions too), then redeploys, and sets a monthly spend limit for the key's workspace in the Anthropic Console. Until then Learn and Ask Penny show no field to type a question (it could only say Penny is unavailable); starters, topic pages and tapped answers work.

## Safe to spend (Plaid)

A preview for MVP2 (US-12): a student links a bank through Plaid Link in Plaid's sandbox, says who covers rent, phone, tuition, groceries and car (me, family, split, not applicable) and how much to keep aside, and Home shows one number: (cash in checking - card balances - bills they pay - set aside) / 30 days. Tapping it opens Your money (`/safe-to-spend`): Today shows each step, with the student's own amounts editable in place; This month (`?tab=month`) is the budget from their last full month of transactions (income, needs, wants, saving, left over or short), every number editable. The bank's Refresh now, Change your answers and Disconnect bank live on Accounts (`/settings/accounts`), from Profile. `PLAID_ENV=sandbox` is Plaid's test banks, open to every student; `PLAID_ENV=production` is real banks for a hand-picked pilot only (Production pilot, below); any other value turns the feature off.

What is kept: the access token, encrypted with AES-256-GCM in the app before it is stored (key in `PLAID_TOKEN_KEY`, never in the database), in the `plaid` schema the Data API does not serve; each account's name, last 4 digits and balance; the student's answers; and transactions for as long as the bank stays linked (Plaid sends up to 2 years at link; id, account id, date, amount, pending, category, merchant name, the bank's description, the payment app, the other party's name, and the city and state, in the private `plaid` schema, read by students only as monthly totals; deleted with the bank link). Never account or routing numbers, street addresses or coordinates, or a Plaid response. The browser never receives the access token. Disconnecting asks Plaid to remove the Item (waiting up to Plaid's 10-second timeout), then deletes all of it at once, even when Plaid is down or never answers: an Item Plaid did not confirm removed is queued, with its encrypted token, in the same private `plaid.account_cleanup` queue account deletion uses, and the daily reminders job removes it at Plaid (Figma E3, Ben, Nov 18; `20261118200000_disconnect_never_blocked.sql`). So that queue is filled by Disconnect as well as by account deletion, and its retry and give-up rules (`plaid.account_cleanup` in `api/data-contract.md`) apply to both. A student with 3 rows already waiting there cannot queue another: that Disconnect changes nothing and asks them to try again tomorrow (429). Schema: `supabase/migrations/20261025210000_bank_link_safe_to_spend.sql`.

Before it can run:

- Yunho applies `supabase/migrations/20261025210000_bank_link_safe_to_spend.sql` by hand in the Supabase SQL editor, after the reminder sender migration. It is safe to run again.
- For This month, `supabase/migrations/20261113120000_your_money_budget.sql` (after `20261113000000_plaid_transactions_item_binding.sql`), the same way. Until it is applied, This month fails to load; Today and Accounts work.
- Then `supabase/migrations/20261114120000_income_counts_family_money.sql`, the same way. Until it is applied, This month loads but its Income leaves out money from family (D34).
- Ben or Mabelle adds these on Vercel (Project Settings, Environment Variables), then redeploys. Until all four are set, safe to spend is hidden and its API answers 503.
- For production only, Yunho also applies `supabase/migrations/20261125120000_plaid_pilot.sql` the same way, before `PLAID_ENV` is set to `production`. Safe to run again; the sandbox never calls it.

| Variable | Where it comes from |
| --- | --- |
| `PLAID_CLIENT_ID` | Plaid dashboard, Developers, Keys. |
| `PLAID_SECRET` | The same page, the secret for the same environment as `PLAID_ENV`. Mark it Sensitive. |
| `PLAID_ENV` | `sandbox`, or `production` for the pilot (below). One per deployment: the production deployment for the pilot, staging and previews on `sandbox`. |
| `PLAID_TOKEN_KEY` | `openssl rand -base64 32`, a different one per environment. Mark it Sensitive and keep a copy in the team password manager: changing or losing it makes every stored token unreadable (students link again). |

To try it: Home, "See what's safe to spend", Try it, Link your bank. In Plaid's sandbox Link: Continue without phone number, search for First Platypus Bank and pick the plain "First Platypus Bank" (not the OAuth ones, which need a redirect URI we have not set up), sign in with `user_good` / `pass_good`, then Continue, Share data and Finish without saving. That user's checking and cash management accounts count as cash (about $12,160), its two cards are subtracted (about $5,430), and savings, CD, money market and HSA show as not counted; loans and investments are never read (checked against the sandbox on Oct 27).

New connections ask Link for two years (730 days) of transaction history (#134) and add Liabilities as an optional product (US-15). Plaid fixes an Item's history when the Item is created, and Liabilities is available in Sandbox without extra product permissions. To get both on an existing sandbox connection, disconnect it (Profile, Accounts, Disconnect bank) and link it again with the test user above, selecting the credit card as well as checking; the normal reconnect flow only repairs an existing Item. Reading Liabilities (`/liabilities/get`), filling in statement dates and balances, and the Liabilities tables are follow-up work.

Locally and in CI the journey tests (`web/e2e/safe-to-spend.spec.ts`) never call Plaid: they start a stand-in on :3597 (`web/e2e/support/fake-plaid.ts`) and answer Link's script in the browser. Start the app for them with `PLAID_CLIENT_ID=e2e-client PLAID_SECRET=e2e-placeholder PLAID_ENV=sandbox PLAID_BASE_URL=http://127.0.0.1:3597` and a `PLAID_TOKEN_KEY` in `web/.env.local`, as the `e2e` job does.

### Production pilot

`PLAID_ENV=production` talks to `https://production.plaid.com` with two limits, both enforced on the server (`web/src/lib/plaid/pilot.ts`) and both kept in the database, where only a team member in the SQL editor can change them (`supabase/migrations/20261125120000_plaid_pilot.sql`). The sandbox ignores both. `PLAID_BASE_URL` set in production turns the feature off: real keys only ever go to Plaid.

- **Who may link.** Only students on the allowlist (`pilot.plaid_students`). Everyone else is never offered Link: Home shows no invitation, first sign-in skips Link your bank, Connect sends them Home, and the API answers 403 `pilot_only`. A student taken off the list keeps seeing, refreshing and disconnecting a bank they already linked, but cannot sign in to it again through Link.
- **How many Items.** Plaid's Trial plan allows 10 production Items, ever: every access token counts, even after the Item is removed, so a disconnect and relink, a test link or a second try each spend one. Each pilot student has an `allowance` (1 by default) and the whole pilot a `budget` (0 until set). A slot of both is taken right before each public token exchange and never given back, even when the exchange fails: Plaid counts an Item when its public token is exchanged (not when Link finishes, for the products Cense uses; [Plaid billing](https://plaid.com/docs/account/billing/)), so a refused or abandoned exchange costs Plaid nothing, and a failed one may. After a failed exchange the student sees "The Cense team will reset your spot" (502 `pilot_link_failed`) and the logs say `plaid_pilot_slot_lost`: raise their allowance by one. When either is used up, Link is not offered and new links are refused before any exchange (503 `bank_link_full`). Signing in again to a bank already linked (update mode) makes no Item and needs no slot.

Every number is in the database, so nothing a browser sends can change it: a pilot student calling `claim_plaid_item_slot()` directly can use up only their own allowance (each slot of it also spends one of the budget).

A student with no room left whose link breaks is never offered Connect again (it would delete the link and then refuse a new one): Accounts says to ask the team for a new spot, and Disconnect says first that it is their last link.

Run these in the Supabase SQL editor (it runs as the database owner; no API role, service role included, can read or write the `pilot` schema):

```sql
-- set the budget once (10 or less on Plaid's Trial plan; leave room for a retry)
update pilot.plaid_item_budget set budget = 9;
-- add a student (allowance 1: one bank, no relink); no row back means a mistyped email
insert into pilot.plaid_students (student_id) select id from auth.users where email = 'student@bu.edu' on conflict do nothing returning student_id;
-- let one student link again after a disconnect (spends another Item)
update pilot.plaid_students set allowance = allowance + 1 where student_id = (select id from auth.users where email = 'student@bu.edu');
-- take a student off
delete from pilot.plaid_students where student_id = (select id from auth.users where email = 'student@bu.edu');
-- how many Items have been made
select budget, used from pilot.plaid_item_budget;
```

Never lower `used` by hand: Plaid does not forget an Item. To stop new links at once, set `budget` to `used`; banks already linked keep working.

Switching environments. Each access token names its environment (`access-sandbox-...`, `access-production-...`), and the app never sends a token to the other one (`web/src/lib/plaid/client.ts`): a link from the other environment shows as "Your bank connection ended", and Disconnect or account deletion queues its Item in `plaid.account_cleanup`, where it waits until the app is back in that environment. So nothing is dropped as "already gone" while it still exists at Plaid, but it is also not removed. Do it in order:

1. Going to production: while still on `sandbox`, disconnect every sandbox link (`select count(*) from public.bank_links;` should be 0) and let the cleanup queue empty (`select count(*) from plaid.account_cleanup where gave_up_at is null;` 0). Then apply the migration, set the budget, add the students, and set `PLAID_ENV=production`.
2. Rolling back: while still on `production`, have each pilot student disconnect (or disconnect them), and wait for the cleanup queue to empty, so every real Item is removed at Plaid. Then set `PLAID_ENV=sandbox`, redeploy, write down `used`, and run `supabase/rollbacks/20261125120000_plaid_pilot.down.sql`.

Not in this change, and needed before banks that sign in on their own site (Chase, Bank of America, Wells Fargo) work in production: an OAuth redirect URI registered with Plaid and passed when the Link token is made.

## Keeping card data current

Card rewards and sign-up bonuses (`web/src/lib/cards/rewards.ts`) change on the issuer's side without notice. Every Monday the Card data check workflow re-reads each card's issuer page and opens one issue, "Card data check: N cards need a look", listing what no longer matches; the unit tests fail once a promotion passes its `expiresOn` and warn about cards not re-read in 120 days. One person works the issue in about 15 minutes a week: [docs/card-data.md](docs/card-data.md).

## Quality checks

```bash
cd web
npm run check
```

CI runs linting, type checking, tests, a production build, secret scanning, OpenAPI validation, and an iOS simulator build on every pull request and push to `main`.

## Installed packages

| Area | Package | Purpose |
| --- | --- | --- |
| Framework | `next`, `react`, `react-dom` | Web application and server route handlers |
| Styling | `tailwindcss`, `shadcn`, `@base-ui/react`, `class-variance-authority`, `clsx`, `tailwind-merge`, `tw-animate-css`, `@gravity-ui/icons` | Accessible UI components, icons, and styling |
| Data | `@supabase/supabase-js`, `@supabase/ssr` | Authentication and database client, and the session cookies |
| Analytics | `posthog-js` | Product analytics and session replay through `track()`, off unless its token is set |
| AI | `@anthropic-ai/sdk` | Ask Penny's typed questions (server only) |
| Validation/API | `zod`, `@asteasolutions/zod-to-openapi`, `openapi-typescript` | Runtime schemas and generated API contracts |
| Quality | `eslint`, `typescript`, `vitest`, `@playwright/test`, `@axe-core/playwright` | Linting, type checking, tests, and journey tests with accessibility checks |

See `web/package.json` and `web/package-lock.json` for exact versions.

Icons come from `@gravity-ui/icons`. `web/components.json` still says `"iconLibrary": "lucide"` because shadcn only accepts the libraries it supports and falls back to lucide when the field is missing. A component added with `npx shadcn add` may import `lucide-react` and add it to `package.json`: swap its icons for Gravity UI ones and remove the package.

## Accounts and keys

Who holds each account. Key values are never stored in this repo or sent over Slack. They live in Vercel's environment variables and in the Supabase dashboard; `web/.env.example` lists the variable names.

| Account | Maintainer / verification path | Current evidence and limits |
| --- | --- | --- |
| GitHub repository | Mabelle (owner) | Active repository; use the PR and Actions pages for current code/check status. |
| Vercel | Project administrators | `main` is the production deployment source; PR previews are separate. Verify each deployment’s current readiness and protection in Vercel. |
| Supabase | Ben and Yunho, with authorized project admins | Preview and production configuration/migration state must be checked in the dashboard; local SQL files alone do not prove hosted application. |
| Resend | Ben | Sign-in/reminder integration is implemented; verify the sending domain, key and actual delivery on the target environment. |
| PostHog | Project administrators | Analytics/error integration is implemented and off when the token is absent. Verify project access and consent settings separately. |
| Anthropic API | Ben | Typed Penny routing is implemented and hidden without its server key. Never add the key to the browser or repo. |
| Google OAuth | Authorized Google/Supabase administrators | Sign-in code is implemented; verify the provider, authorized origins and redirect URLs on the target environment. |
| Domain | Ben | The repository documents `censefinance.com`; DNS and current availability are operational checks, not inferred from this table. |

This replaces the October 4 provisioning checklist. It records implementation and who can verify external state; it does not assert that every service is currently enabled or that a hosted walkthrough has passed.

## How we work

- Branching, pull requests, review and merging: see [CONTRIBUTING.md](CONTRIBUTING.md).
- Project board: the [CENSE backlog in Notion](https://app.notion.com/p/CENSE-e65780cd945383649fc6813e1593290a) holds the user stories, sub-tasks, sprints and status.
- AI Usage Log: [docs/ai-usage-log.md](docs/ai-usage-log.md).
