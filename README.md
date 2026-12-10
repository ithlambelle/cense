# Cense

**The money mentor we never had.** Money apps are built for a steady paycheck and show you where your money already went. Cense is built for student money, which rarely comes on a schedule (work-study, a refund once a semester, summer pay, help from family), and it tells you what to do before it's due: what is safe to spend today, which first credit card fits you, and when to pay so a bill never costs you.

- **Live app:** [censefinance.com](https://censefinance.com). Everything works there except bank linking, which is open only to the students in our real-bank pilot.
- **Full experience on a test bank:** staging, on Plaid's sandbox. The link, a shared login and the steps are in the judge onboarding guide on our [Demo Day project page](https://www.notion.so/253780cd9453806baf4cc82edf107486).
- **Built by:** five Boston University students in the BU Spark! Innovation Program (XC 475), Fall 2026.

## For judges

Bank linking is piloting with real students on Plaid's free trial, which allows only a few bank links, so it is not open on the live app. To try the full flow, including linking a test bank, use staging: the judge onboarding guide on our [Demo Day project page](https://www.notion.so/253780cd9453806baf4cc82edf107486) has the link, a shared login with a test bank and a goal already set up, and the steps to make your own account.

Staging holds made-up data only (Plaid's sandbox and a separate database), so nothing you do there touches a real student. Please don't delete the shared judge account or disconnect its bank.

## What Cense does

| | | | | |
| :---: | :---: | :---: | :---: | :---: |
| ![Home: safe to spend today and Coming up](docs/screenshots/home.png) | ![Your money: how the number is built](docs/screenshots/your-money.png) | ![Your plan for a goal](docs/screenshots/your-plan.png) | ![A first card match with its reasons](docs/screenshots/card-match.png) | ![Learn and Ask Penny](docs/screenshots/learn.png) |
| **Home.** One number that is safe to spend today, built from pay, then what is coming up before the next payday. | **Your money.** Every step of the number: what the bank shows, what the student told us, and what is held back. | **Your plan.** A goal (here a $1,000 emergency fund) is set aside before the daily number. | **Card match.** The first card that fits the student's history and spending, with the reasons. | **Learn and Ask Penny.** Checked answers with their source, and questions in the student's own words. |

Screenshots: staging, the judge account, iPhone size, Dec 9, 2026.

**The student's path** (the Demo Day goal: all of it in under two minutes):

1. **Link a bank** through Plaid. Cense never sees the bank login and cannot move money. A student can link more than one bank and choose which accounts count.
2. **Penny reads the bank:** paychecks, rent, phone, subscriptions, and bills that come only every few months.
3. **Looks right?** The student confirms or corrects what Penny found, including money from family, which counts as income.
4. **Pick a goal** (emergency fund, a trip, paying off a card).
5. **Your plan** sets the goal's money aside each month.
6. **One next step on Home,** under the safe to spend number and the dates coming up.

Around that path: a first-card quiz with matches from 53 cards (fit rules v1.5), reminders before a statement closes and before a payment is due, a plan after a denial, Learn and Ask Penny, a calendar, and Delete my account.

## Status (Dec 9, 2026)

| | |
| --- | --- |
| Production | [censefinance.com](https://censefinance.com), deployed from `main` on every merge. Real-bank pilot on Plaid Production (Trial plan). |
| Staging | `staging.censefinance.com`, on Plaid's sandbox and its own database, fast-forwarded to `main` on every merge (`.github/workflows/sync-staging.yml`). |
| Tests | 3,245 unit and integration tests in 253 files (Vitest), 39 journey test files (Playwright, run against a local stack), 33 database test files (pgTAP), all run in CI on every pull request. |
| Pull requests | 182 merged since Oct 4, 2026, each through CI. |
| Safe to spend | The income-based model (v2.1) is on in Production and staging (`SAFE_TO_SPEND_MODEL=v2`). |
| iOS | `ios/` is a placeholder shell that CI builds; the app students use is the mobile web app. See Known gaps. |

## Team

| Name | Role |
| --- | --- |
| Ben Brosnahan | Product manager |
| Mabelle Lambert | Full stack and backend |
| Yunho Choi | Data and database |
| Niki Taradash | Product design |
| Katie Lee | Product design |

## Repository layout

- `web/`: the app. Next.js 16 (App Router) and React 19 in TypeScript, Tailwind CSS, shadcn/ui, Zod and Supabase. Pages and the REST API (`/api/v1`) live together.
- `supabase/`: SQL migrations (`migrations/`), their hand-run undo scripts (`rollbacks/`), database tests (`tests/database`, pgTAP), CI checks (`checks/`), email templates and the local stack's config (`config.toml`).
- `api/`: `openapi.yaml`, generated from the Zod schemas (51 paths), its TypeScript types, and `data-contract.md`, the tables, row level security and database functions the API relies on.
- `docs/`: screenshots, the analytics tracking plan, card data upkeep, the card matching rules, the AI usage log and integration notes.
- `ios/`: a SwiftUI placeholder shell (32 lines), generated with XcodeGen and built in CI.
- `tokens.json`: shared design tokens.
- `.github/`: CI, the weekly card data check, the Penny eval and the staging sync.

## Architecture

### Stack

| Layer | Choice |
| --- | --- |
| Frontend | Next.js 16 and React 19 in TypeScript, styled with Tailwind CSS. A mobile-first web app that can be installed to the Home Screen. |
| Backend | TypeScript route handlers under `/api/v1` on Vercel, described by `api/openapi.yaml`. Business rules (card fit, safe to spend, reminders, next step) run on the server only. A daily job on Vercel Cron sends reminders and cleans up (see Reminder emails). |
| Database | Supabase Postgres. Schema changes only through SQL migrations in this repo. Row level security on every table that holds student data; bank data in a private `plaid` schema the Data API does not serve. |
| Auth | Supabase Auth: an emailed sign-in code, a password, or Google. Staging is password only (see Staging for judges). |
| Bank data | Plaid: Link, Transactions and Liabilities, two years of history at link. Production for the pilot, sandbox everywhere else. |
| AI | Claude (Anthropic) behind Ask Penny, server only, choosing among checked answers. It never makes a recommendation. |
| Email | Resend, for sign-in codes, password resets and reminders. |
| Analytics and errors | PostHog, pseudonymous, off unless its token is set; errors from the browser and the server. |
| Hosting and DNS | Vercel (Production, Preview per pull request, and the `staging` branch); the domain on Cloudflare. |
| Testing and CI | Vitest, Playwright with accessibility checks, pgTAP, and GitHub Actions on every pull request. |

### Diagram

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 80, "rankSpacing": 60}}}%%
flowchart TB
    student(["Student, 18 to 22<br/>phone first"])

    subgraph FE["1. Frontend"]
        web["Web app<br/>Next.js + React + TypeScript<br/>mobile first, installable to Home Screen"]
    end

    subgraph BE["2. Backend: Next.js route handlers on Vercel"]
        api["REST API /api/v1<br/>TypeScript route handlers<br/>OpenAPI contract"]
        authz["Authorization<br/>checked in server code on every request"]
        rules["Rules<br/>card fit, safe to spend,<br/>Home's next step, goals"]
        penny["Ask Penny<br/>checked answers, crisis check,<br/>limits"]
        remind["Daily job<br/>reminders, Plaid cleanup,<br/>old limit rows"]
        cron["Vercel Cron, once a day"]
    end

    subgraph DATA["3. Data"]
        cards["Card catalog<br/>typed files in the repo"]
        db[("Supabase Postgres<br/>row level security,<br/>private plaid schema")]
        auth["Supabase Auth<br/>code, password, Google"]
    end

    subgraph EXT["4. External services"]
        plaid["Plaid<br/>Link, Transactions, Liabilities"]
        claude["Claude (Anthropic)<br/>picks a checked answer"]
        resend["Resend<br/>sign-in codes and reminders"]
        posthog["PostHog<br/>analytics and error tracking"]
        issuers["Card issuers<br/>their own preapproval and application pages"]
    end

    subgraph OPS["Build and operations"]
        github["GitHub<br/>review + CI on every pull request<br/>main deploys to Production<br/>and fast-forwards staging"]
    end

    student --> web
    web -->|"sign in"| auth
    web -->|"HTTPS + session"| api
    web -->|"Plaid Link"| plaid
    api --> authz
    authz --> rules
    authz --> penny
    cron --> remind
    cards -->|"card facts"| rules
    rules --> db
    remind --> db
    api -->|"token exchange, transactions"| plaid
    plaid -->|"webhook"| api
    penny --> claude
    auth -->|"codes"| resend
    remind -->|"reminder emails"| resend
    api -->|"links out"| issuers
    api -->|"events and errors"| posthog
    github --> BE
```

### External services

| Service | What we use it for |
| --- | --- |
| Supabase | Postgres database and sign-in. Two projects: production, and `cense-preview` for previews, staging and local work. |
| Vercel | Hosting, a preview deployment per pull request, the `staging` branch, and the daily cron job. |
| Plaid | Bank linking. Production keys for the pilot only; sandbox (test banks) on staging and previews. |
| Anthropic | Claude, for Ask Penny's typed questions. |
| Resend | Sign-in codes, password resets and reminder emails, from `send.censefinance.com`. |
| PostHog | Product analytics, session replay (masked) and error tracking. |
| Cloudflare | DNS for `censefinance.com`. |
| Healthchecks.io | Optional alert when the daily job fails or stops. |
| Google OAuth | "Continue with Google" through Supabase Auth. |
| Card issuer websites | Links out to each issuer's own preapproval check and application. No API; Cense never submits an application. |
| GitHub Actions | CI, the weekly card data check, the Penny eval, and the staging sync. |

### Environments

| Environment | Where it runs | Database | Plaid |
| --- | --- | --- | --- |
| Local | Your laptop, `npm run dev:local` | Local Supabase stack in Docker | A stand-in server in tests; sandbox if you set keys |
| Preview | Vercel, one per pull request | `cense-preview` | Sandbox |
| Staging | Vercel, branch `staging` at `staging.censefinance.com`, behind Vercel's protection (the judge link carries a bypass) | `cense-preview` | Sandbox |
| Production | Vercel, from `main`, at `censefinance.com` | Production project | Production, pilot students only |

### Technical risks and mitigations

| Risk | Mitigation |
| --- | --- |
| A signed-in student can reach Supabase's data API directly, without going through our server. | Row level security on every table that holds student data, bank data in a schema the Data API does not serve, and a CI journey test (`web/e2e/cross-student.spec.ts`) that signs in as two students and proves neither can read or change the other's records, through the API or straight to the database. |
| A stolen database copy could expose bank access. | Plaid access tokens are encrypted in the app (AES-256-GCM, key in `PLAID_TOKEN_KEY`, never in the database), tied to their student and bank. The browser never receives one. |
| Plaid's Trial plan allows 10 production bank links, ever. | The pilot allowlist and budget live in the database, checked on the server before every token exchange (see Production pilot). |
| Safe to spend could tell a student they have money they don't. | Income drives the number, extra cash never raises it, it never goes below $0, every step is shown in How it adds up, and the model has an off switch (`SAFE_TO_SPEND_MODEL`). |
| Card terms and links go stale, so a recommendation could rest on old facts. | Card data lives in typed files with a last-verified date, is validated in CI, changes only through a reviewed pull request, and is re-read weekly (see Keeping card data current). |
| Google sign-in may not work inside the app once it is saved to the iPhone Home Screen. | The emailed code and the password work there and are always offered. |
| The reminder job could send a reminder twice, or stop without anyone noticing. | Each reminder is claimed once by a unique key, so a rerun cannot send it again, and each run can ping a Healthchecks.io check that emails the team when a send fails or a day passes with no run. |

### Mentor feedback on the stack

Comments from our mentors on Oct 5, 2026, and what we did with each.

| Mentor | Comment | What we did |
| --- | --- | --- |
| Steven (Slack) | The diagram showed no backend | Redrew it to show the route handlers, rules and the daily job. |
| Steven (Slack) | Had you considered Flutter | Stayed with Next.js and a mobile-first web app, with a native SwiftUI app later, for a better experience at the cost of managing more than one language and leaving out Android for now. |
| Steven (meeting) | Wants more backend detail: monolith or microservices, tiers | One Next.js app on Vercel (a modular monolith): pages and API route handlers in the same deployment, rules in server-only modules, Postgres with row level security behind it. The diagram above shows the tiers. |
| Kumar (meeting) | Vercel plus Supabase is right for an MVP; moving to AWS later is common | No change. |

## Local setup

The app needs a Supabase project to run: without `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, every page and API route answers an error. The simplest way to get one is the local stack, which needs Docker. Use Node 24 (`.nvmrc`; `nvm use` picks it up), the version CI uses.

```bash
npx supabase start        # from the repo root; the first run pulls the Docker images
npx supabase status       # copy the API URL and publishable key into web/.env.local
cd web
cp .env.example .env.local   # then paste the two values above
npm install
npm run dev:local         # http://localhost:3300
npm run seed:local        # optional, in a second terminal: six test students, one per Home state
```

Everything else is optional and off until its variables are set (Plaid, Ask Penny's typed questions, reminders, analytics); `web/.env.example` lists every variable and what it turns on.

### Journey tests

The journey tests (Playwright) and the seed script run against a local Supabase stack, never a hosted project. They need Docker. CI runs the same tests on every pull request (the `e2e` job in `.github/workflows/ci.yml`), so a pull request is green only when they pass.

The stack's config is `supabase/config.toml` (migrations from `supabase/migrations`, sign-in emails that show the code, Mailpit at http://127.0.0.1:54324). From the repo root:

```bash
npx supabase test db      # the database tests (supabase/tests/database)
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

## Privacy and security

- **Privacy policy:** public at [censefinance.com/privacy](https://censefinance.com/privacy), reviewed with the BU Law Clinic, and linked from sign-up and Link your bank.
- **Student data:** row level security on every table that holds it, proven by the cross-student journey test; bank data in a private `plaid` schema; Plaid tokens encrypted in the app (see Safe to spend).
- **Reads of bank data:** a read-only `cense_analytics` role sees only counts, never rows, and leaves out students who opted out of analytics; pgaudit logs every read of the bank tables by an administrator or that role (`supabase/migrations/20261206120000_analytics_readonly_role.sql`, `20261206120100_pgaudit_plaid_reads.sql`).
- **Sign-in limits:** five wrong guesses end a code, with per-email and per-IP limits keyed by an HMAC so the database holds no email or IP (see Reminder emails, Sign-in limit key).

Product analytics (PostHog) is off unless `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` is set, so local runs, tests and CI send nothing. With it set, the browser sends events to `/rx` on the app's own origin, which `web/next.config.ts` forwards to PostHog (US region); `web/src/proxy.ts` passes on only an allowlist of headers, so session cookies never leave. Every event is defined in `web/src/lib/analytics-catalog.ts` and sent with `track()` from `web/src/lib/analytics.ts`, which rejects anything not in the catalog; the readable tracking plan is [docs/analytics-events.md](docs/analytics-events.md), generated with `npm run analytics:docs`. Addresses lose everything after "?" before sending, and text that restates a student's answers or card status carries the `ph-sensitive` class, which masks it in session replay and keeps it out of autocapture. Team accounts listed in `INTERNAL_STUDENT_IDS` are marked `is_internal`.

Every page has a Content Security Policy with a fresh nonce per response (`web/src/lib/security/csp.ts`, set in `web/src/proxy.ts`): only the scripts Next.js sends with that nonce, and the scripts they load (Plaid Link, PostHog's replay and error scripts), can run, so an injected script cannot. This makes every page render per request (the root layout calls `connection()`). In production and locally the script rule, plugins, `<base>`, form targets and framing are enforced; the allowlists for requests, frames, images, fonts and styles (the app itself, `cdn.plaid.com`, Plaid's API hosts) are report-only. On Vercel previews (`VERCEL_ENV=preview`) the script rule is report-only too, so Vercel's toolbar still loads. API routes get no page policy (the unsubscribe page sets its own); images and `/_next/static` get `frame-ancestors 'none'` from `web/next.config.ts`. Browsers send breaches to `POST /api/v1/csp-report`, which logs one `csp_violation` line with the rule, the blocked origin and the page path (never a query string). To check a preview: `curl -sI <preview URL>/sign-in` shows a `content-security-policy-report-only` header with `script-src 'nonce-...'` and a `content-security-policy` header without `script-src`; then walk Safe to spend's connect step (real Plaid sandbox Link) and a few screens with analytics on, with the browser console open. Any `[Report Only]` line not about vercel.live or vercel.com is a gap, and also shows as `csp_violation` in the deployment's logs. With none, set `ENFORCE_FULL_POLICY` to true. A new third-party script, frame or API host must be added in `csp.ts`; `web/e2e/content-security-policy.spec.ts` fails on any breach. Zod runs jitless in the browser (`web/src/lib/zod-jitless.ts`) because the policy allows no eval.

Error tracking uses the same PostHog project and the same token, so it is off wherever analytics is. In the browser it catches errors nothing handled and errors a screen catches through `reportError()` (`web/src/lib/report-error.ts`); on the server, `web/src/instrumentation.ts` sends any route or page that throws, with the route's file path and method only, never its address, headers or a student id. Alerts for new issues are set in PostHog (S51).

A student can turn analytics and session recordings off with the Analytics switch on Security and privacy (`/settings/privacy`). It is saved to their profile (`profiles.analytics_opted_out_at`), so it follows them to every device, and applied with PostHog's own opt-out; a browser that sends Global Privacy Control or Do Not Track is opted out whatever the switch says (`respect_dnt`).

## Google sign-in that names Cense

Not turned on yet: today Google's chooser still names Supabase. The code is ready; these are the steps.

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

Reminders go out 3 days before a statement closes and 3 days before a payment is due, plus a check on autopay the day after the first statement closes (`web/src/lib/reminders/schedule.ts`). Vercel Cron calls `GET /api/v1/cron/reminders` once a day at 13:00 UTC (`web/vercel.json`; the Hobby plan runs it at some point in that hour, so 8:00 to 10:00 Eastern). The job schedules every card's next reminders, claims the ones due today, at most one per student, sends each through Resend's API and marks it sent. A failed send is tried again the next day, 3 times at most. Each email has one button, Open Cense, which opens Updates (`/updates`), where every sent reminder is also a card the student can act on, snooze or dismiss for the billing cycle; the same run raises the one in-app follow-up 2 days after a statement closes if it was not marked paid. Every email links to Reminder settings (`/settings/reminders`) and has an unsubscribe link and the one-click `List-Unsubscribe` headers. Rules and functions: [api/data-contract.md](api/data-contract.md).

Setup (done for production; kept here for a new environment):

- Apply `supabase/migrations/20261024220000_reminder_sender.sql` by hand in the Supabase SQL editor, after the reminders migration, then `20261025200000_reminder_fixes.sql`. To undo the last one, run `supabase/rollbacks/20261025200000_reminder_fixes.down.sql` the same way (`supabase/rollbacks` is never run on its own).
- Add these on Vercel (Project Settings, Environment Variables, Production), then redeploy:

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
- **Questions about the student's own number** ("why is my safe to spend $0?", "why did my number go down?") are caught on the server before any model call and answered from the student's own plan, in fixed words (`web/src/lib/penny/safe-to-spend.ts`). They do not count toward the daily limit. Questions Penny has no checked answer for are counted, never stored, so we can see which answers to write next.
- **Nothing about a question is stored.** `penny_asks` (migration `20261025160000_penny_asks.sql`) keeps who and when, for the limits: 20 typed questions per student and 300 across all students in any 24 hours, checked by `claim_penny_ask()`, which only the server can call (with the service role, for the student in the session; `SUPABASE_SERVICE_ROLE_KEY` must be set wherever typed questions should work). A row is deleted once it is two days old, by the next claim or by the daily reminders job, so none stays more than 3 days and 1 hour on days the job runs (see Deleting an account).
- **Test set:** 165 questions in `web/src/lib/penny/test-set.ts`. The parts that need no model run in `npm run check`; `npm run penny:eval` asks the real model all of them (about 50 cents a run), and the `Penny eval` workflow runs it when Penny's files change, after a reviewer approves the run (below).

Setup (done for production; kept here for a new environment):

- Apply `supabase/migrations/20261025160000_penny_asks.sql` in the Supabase SQL editor, then `20261117110000_security_quotas.sql`, which makes the claim service role only.
- `SUPABASE_SERVICE_ROLE_KEY` is set on Vercel wherever typed questions should work (Production, and Preview with the preview project's key if pull request previews should answer them). Without it the server cannot claim a question and answers 503 `penny_unavailable`.
- The repository owner sets up the `penny-eval` environment once, since that workflow runs a pull request's own code with a real key (Settings, Environments, New environment, name `penny-eval`): tick Required reviewers and add the owner (and Ben, so the owner's own pull requests can be approved by someone else), tick Prevent self-review, leave Allow administrators to bypass unticked, leave Deployment branches and tags at No restriction (pull request runs need it), and add the environment secret `ANTHROPIC_API_KEY`. Then delete any repository secret named `ANTHROPIC_API_KEY` (Settings, Secrets and variables, Actions): a repository secret can be read by any workflow on any branch, so it would undo the gate. Before approving a run, read the pull request's whole diff, `package.json` and workflow files included.
- Add `ANTHROPIC_API_KEY` on Vercel (Project Settings, Environment Variables, Production, and Preview only if pull request previews should answer typed questions too), redeploy, and set a monthly spend limit for the key's workspace in the Anthropic Console. Until then Learn and Ask Penny show no field to type a question (it could only say Penny is unavailable); starters, topic pages and tapped answers work.

## Safe to spend (Plaid)

A student links one or more banks through Plaid Link, Penny reads two years of transactions, the student answers Looks right? (and who covers rent, phone, tuition, groceries and car: me, family, split, not applicable), and Home shows one number: what is safe to spend today. Tapping it opens Your money (`/safe-to-spend`): Today shows each step of the number, with the student's own amounts editable in place; This month (`?tab=month`) is the month's budget (income, needs, wants, saving, left over or short), every number editable. Banks, Change your answers and Disconnect live on Accounts (`/settings/accounts`); which accounts count is on `/settings/safe-to-spend` (checking, cash management and prepaid count by default; savings does not; cards are always subtracted).

**Two models, one switch.** `SAFE_TO_SPEND_MODEL=v2` turns on the income-based model; unset, or any other value, keeps v1. Both are on Production and staging as v2 today; deleting the variable and redeploying is the off switch.

- **v1:** (cash in counted accounts - card balances - bills the student covers in the next 30 days - set aside) / 30, never below $0 (`web/src/lib/safe-to-spend/compute.ts`).
- **v2 (income drives the number, `web/src/lib/safe-to-spend/plan.ts`):** monthly income is the fewest paychecks any month has (twice a month and every two weeks both count 2) times a low recent paycheck, so it errs low. The daily amount is (income - bills - bills Penny found - the goal's set-aside) / 30.4, never below $0. A look ahead to the next payday can only lower it: extra cash never raises it (Your money says how much is beyond the bill cushion). A bill cushion is set aside each day for bills that land before payday, at most half the daily amount. Bills every 3, 6 or 12 months are held back in full. Money not spent rolls over across the days left. With no paycheck found, the number is $0 and the screen says so; for income with no schedule, the student's answer to the least they're sure to make in a month is used. Every number How it adds up shows is a field of the plan, so the screen and the math cannot disagree.

What is kept: the access token, encrypted with AES-256-GCM in the app before it is stored (key in `PLAID_TOKEN_KEY`, never in the database), in the `plaid` schema the Data API does not serve; each account's name, last 4 digits and balance; the student's answers; and transactions for as long as the bank stays linked (Link asks Plaid for 730 days at link; id, account id, date, amount, pending, category, merchant name, the bank's description, the payment app, the other party's name, and the city and state, in the private `plaid` schema, read by students only as monthly totals; deleted with the bank link). Never account or routing numbers, street addresses or coordinates, or a Plaid response. The browser never receives the access token. Disconnecting asks Plaid to remove the Item (waiting up to Plaid's 10-second timeout), then deletes all of it at once, even when Plaid is down or never answers: an Item Plaid did not confirm removed is queued, with its encrypted token, in the same private `plaid.account_cleanup` queue account deletion uses, and the daily reminders job removes it at Plaid (Figma E3, Ben, Nov 18; `20261118200000_disconnect_never_blocked.sql`). So that queue is filled by Disconnect as well as by account deletion, and its retry and give-up rules (`plaid.account_cleanup` in `api/data-contract.md`) apply to both. A student with 3 rows already waiting there cannot queue another: that Disconnect changes nothing and asks them to try again tomorrow (429). Schema: `supabase/migrations/20261025210000_bank_link_safe_to_spend.sql`.

Setup (done for production and `cense-preview`; kept here for a new environment):

- Apply `supabase/migrations/20261025210000_bank_link_safe_to_spend.sql` by hand in the Supabase SQL editor, after the reminder sender migration. It is safe to run again.
- For This month, `supabase/migrations/20261113120000_your_money_budget.sql` (after `20261113000000_plaid_transactions_item_binding.sql`), the same way. Until it is applied, This month fails to load; Today and Accounts work.
- Then `supabase/migrations/20261114120000_income_counts_family_money.sql`, the same way. Until it is applied, This month loads but its Income leaves out money from family (D34).
- Add these on Vercel (Project Settings, Environment Variables), then redeploy. Until all four are set, safe to spend is hidden and its API answers 503.
- For production only, also apply `supabase/migrations/20261125120000_plaid_pilot.sql` the same way, before `PLAID_ENV` is set to `production`. Safe to run again; the sandbox never calls it.

| Variable | Where it comes from |
| --- | --- |
| `PLAID_CLIENT_ID` | Plaid dashboard, Developers, Keys. |
| `PLAID_SECRET` | The same page, the secret for the same environment as `PLAID_ENV`. Mark it Sensitive. |
| `PLAID_ENV` | `sandbox`, or `production` for the pilot (below). One per deployment: the production deployment for the pilot, staging and previews on `sandbox`. |
| `PLAID_TOKEN_KEY` | `openssl rand -base64 32`, a different one per environment. Mark it Sensitive and keep a copy in the team password manager: changing or losing it makes every stored token unreadable (students link again). |

To try it on staging or a preview, follow the judge onboarding guide (see For judges above): it names our custom Plaid sandbox user, whose made-up transactions include a paycheck every two weeks, rent, a phone bill, a subscription and a student card. Plaid's default sandbox user has no paycheck, so its number is $0.

Optional settings: `PLAID_REDIRECT_URI` (with the return screen `/safe-to-spend/oauth`) lets banks that sign in on their own site use Link, and `PLAID_WEBHOOK_URL` lets Plaid tell `POST /api/v1/bank-link/webhook` (signature checked) when new transactions are ready. Liabilities fills in a card's statement and due days on refresh, only when it is clearly the same card the student tracks.

Locally and in CI the journey tests (`web/e2e/safe-to-spend.spec.ts`) never call Plaid: they start a stand-in on :3597 (`web/e2e/support/fake-plaid.ts`) and answer Link's script in the browser. Start the app for them with `PLAID_CLIENT_ID=e2e-client PLAID_SECRET=e2e-placeholder PLAID_ENV=sandbox PLAID_BASE_URL=http://127.0.0.1:3597` and a `PLAID_TOKEN_KEY` in `web/.env.local`, as the `e2e` job does.

### Production pilot

`PLAID_ENV=production` talks to `https://production.plaid.com` with two limits, both enforced on the server (`web/src/lib/plaid/pilot.ts`) and both kept in the database, where only a team member in the SQL editor can change them (`supabase/migrations/20261125120000_plaid_pilot.sql`). The sandbox ignores both. `PLAID_BASE_URL` set in production turns the feature off: real keys only ever go to Plaid.

- **Who may link.** Only students on the allowlist (`pilot.plaid_students`). Everyone else is never offered Link: Home shows no invitation, first sign-in skips Link your bank, Connect sends them Home, and the API answers 403 `pilot_only`. A student taken off the list keeps seeing, refreshing and disconnecting a bank they already linked, but cannot sign in to it again through Link.
- **How many Items.** Plaid's Trial plan allows 10 production Items, ever: every access token counts, even after the Item is removed, so a disconnect and relink, a test link or a second try each spend one. Each pilot student has an `allowance` (1 by default) and the whole pilot a `budget` (0 until set). A slot of both is taken right before each public token exchange and never given back, even when the exchange fails: Plaid counts an Item when its public token is exchanged (not when Link finishes, for the products Cense uses; [Plaid billing](https://plaid.com/docs/account/billing/)), so a refused or abandoned exchange costs Plaid nothing, and a failed one may. After a failed exchange the student sees "The Cense team will reset your spot" (502 `pilot_link_failed`) and the logs say `plaid_pilot_slot_lost`: raise their allowance by one. When either is used up, Link is not offered and new links are refused before any exchange (503 `bank_link_full`). Signing in again to a bank already linked (update mode) makes no Item and needs no slot.

Every number is in the database, so nothing a browser sends can change it: a pilot student calling `claim_plaid_bank_slot(institution)` (or the older `claim_plaid_item_slot()`) directly can use up only their own allowance (each slot of it also spends one of the budget), and never for a bank they already have or are linking, or past 10 banks.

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

Banks that sign in on their own site (Chase, Bank of America, Wells Fargo) need `PLAID_REDIRECT_URI`, registered in the Plaid Dashboard. It is set in Production; no pilot student has linked one of those banks yet.

### Staging for judges

`staging.censefinance.com` is the `staging` branch on Vercel, on Plaid's sandbox and the `cense-preview` database, so it holds made-up data only. `.github/workflows/sync-staging.yml` fast-forwards `staging` to `main` on every push to `main` (and fails rather than overwrite commits only staging has), so staging always runs what production runs. Code that checks for staging (`VERCEL_ENV=preview` with `VERCEL_GIT_COMMIT_REF=staging`):

- Sign-in and sign-up are password only, with no emailed code or Google (`web/src/lib/auth/password-only.ts`), because the preview database's built-in mailer cannot send codes at volume. Email confirmation is off on `cense-preview` for the same reason.
- The Content Security Policy's script rule is enforced as in production, and the `/dev` pages are off (`web/src/lib/dev-only.ts`). Other previews keep the script rule report-only.
- Vercel's Deployment Protection still guards the address; the judge link in the guide carries a Protection Bypass for Automation secret (never in this repo) and sets a cookie, so it keeps working across deploys. The secret is deleted after Demo Day.

## Home's next step, goals and card matching

**One next step.** Home always shows one next step, the first of these rules whose trigger holds (`web/src/lib/home/next-step.ts`, table-tested): link your bank; check what Penny found; cover the essentials (more went out than came in last month); turn on autopay for an approved card; start an emergency fund ($1,000 or one month of essentials, whichever is more); find a card that fits (only when the student has no card at the bank and none tracked); then the student's goal. Two more rules (pay down a card, grow the emergency fund) are written and cut for now.

**Goals.** Pick a goal (`/start/goal`) suggests an amount and a date; Your plan (`/start/plan`) shows the month the same way How it adds up does, and Accept plan writes the goal's monthly amount to the student's set-aside, which safe to spend and This month then subtract (`POST /api/v1/me/goal/accept`).

**Card matching.** A seven-question quiz (income is pre-filled from the bank when one is linked) ranks the catalog with fit rules v1.5 (`web/src/lib/rules/fit-tier.ts`, `docs/student-card-matching.md`): every eligibility gate first, then fit, cautions, published history evidence, an upgrade path, no annual fee, unsecured, estimated first-year value, and only then the lowest history requirement. The catalog (`web/src/lib/cards/cards.json`) has 53 cards: 13 we recommend, 40 to explore, and one closed to new applicants that is never shown. Each result is saved with its rules version. Cense is not paid by issuers for its rankings.

## Keeping card data current

Card rewards and sign-up bonuses (`web/src/lib/cards/rewards.ts`) change on the issuer's side without notice. Every Monday the Card data check workflow re-reads each card's issuer page and opens one issue, "Card data check: N cards need a look", listing what no longer matches; the unit tests fail once a promotion passes its `expiresOn` and warn about cards not re-read in 120 days. One person works the issue in about 15 minutes a week: [docs/card-data.md](docs/card-data.md).

## Quality checks

```bash
cd web
npm run check
```

`npm run check` runs lint, type checking, the unit tests, the OpenAPI and analytics-doc drift checks, and a production build. CI (`.github/workflows/ci.yml`) runs on every pull request and push to `main`, with five required jobs: `web` (`npm audit`, then `npm run check`), `e2e` (the database tests, then the journey tests against a local Supabase stack, with stand-in Plaid, Resend and Claude servers), `api-contract` (Redocly lint of `api/openapi.yaml`), `secret-scan` (TruffleHog over the full history; a gitleaks pre-commit hook runs locally) and `ios` (an iOS simulator build). The Card data check runs weekly and the Penny eval runs when Penny's files change.

## Installed packages

| Area | Package | Purpose |
| --- | --- | --- |
| Framework | `next`, `react`, `react-dom` | Web application and server route handlers |
| Styling | `tailwindcss`, `shadcn`, `@base-ui/react`, `class-variance-authority`, `clsx`, `tailwind-merge`, `tw-animate-css`, `@gravity-ui/icons` | Accessible UI components, icons, and styling |
| Data | `@supabase/supabase-js`, `@supabase/ssr` | Authentication and database client, and the session cookies |
| Analytics | `posthog-js`, `posthog-node` | Product analytics and session replay through `track()` in the browser; server errors from `src/instrumentation.ts`. Both off unless the token is set |
| AI | `@anthropic-ai/sdk` | Ask Penny's typed questions (server only) |
| Validation/API | `zod`, `@asteasolutions/zod-to-openapi`, `openapi-typescript`, `@redocly/cli` | Runtime schemas, the generated API contract and its lint |
| Server | `jose`, `server-only` | Checking Plaid's webhook signatures; keeping server modules out of the browser |
| Quality | `eslint`, `eslint-config-next`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/dom`, `@playwright/test`, `playwright-core`, `@axe-core/playwright` | Linting, type checking, unit tests, and journey tests with accessibility checks |
| Scripts | `tsx`, `yaml` | Running the TypeScript scripts in `web/scripts` (seed, OpenAPI, card checks, Penny eval) |

See `web/package.json` and `web/package-lock.json` for exact versions.

Icons come from `@gravity-ui/icons`. `web/components.json` still says `"iconLibrary": "lucide"` because shadcn only accepts the libraries it supports and falls back to lucide when the field is missing. A component added with `npx shadcn add` may import `lucide-react` and add it to `package.json`: swap its icons for Gravity UI ones and remove the package.

## Accounts and keys

Who holds each account. Key values are never stored in this repo or sent over Slack. They live in Vercel's environment variables and the providers' dashboards; `web/.env.example` lists the variable names.

| Account | Held by | Status (Dec 9) |
| --- | --- | --- |
| GitHub repository | Mabelle (owner) | Active; `main` deploys to production, `staging` follows `main` |
| Vercel | Mabelle's team, Ben as member | Production, previews and staging |
| Supabase | Ben (organization owner); Mabelle and Yunho as admins | Production project, and `cense-preview` for previews, staging and development |
| Plaid | Ben | Production on the Trial plan (10 bank links, ever) for the pilot; sandbox elsewhere |
| Resend | Ben | Active, free plan (100 emails a day), sending from `send.censefinance.com` |
| PostHog | Ben | Active (US region) |
| Anthropic API (Ask Penny) | Ben | Active, with spend limits; a separate low-limit key for staging |
| Domain and DNS (`censefinance.com`, Cloudflare) | Ben | Active |
| Google OAuth client | Ben, with Mabelle | Supabase's flow active; our own client not turned on yet (see Google sign-in) |

## Known gaps

What we know is not done, so nobody has to find it:

- **iOS:** `ios/` is a 32-line SwiftUI placeholder that CI builds. Students use the mobile web app, installable to the Home Screen. A native app is planned after Demo Day.
- **Large screens:** a few components have grown past 450 lines (`home-view.tsx`, `approved-card.tsx`, `card-detail-view.tsx`, `penny-chat.tsx`, `sign-in-flow.tsx`). Splitting them is the first refactor after the code freeze.
- **Banks with their own sign-in page** (Chase, Bank of America, Wells Fargo) are supported in code but not yet tested with a pilot student.
- **Google's chooser** still names Supabase rather than Cense until our own Google client is turned on.
- **`supabase/config.toml`** names a `seed.sql` that does not exist; seeding is `npm run seed:local`, through the app.

## How we work

- Branching, pull requests, review and merging: see [CONTRIBUTING.md](CONTRIBUTING.md). Every pull request needs green CI; changes to money math or sign-in always get a teammate's review.
- Project board: the [Cense backlog in Notion](https://app.notion.com/p/CENSE-e65780cd945383649fc6813e1593290a) holds the user stories, sprints and the roadmap to Demo Day.
- AI usage log: [docs/ai-usage-log.md](docs/ai-usage-log.md).
