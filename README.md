# CENSE

CENSE helps students choose a first credit card with clear, personalized guidance, understand their spending, and build healthy credit habits afterward.

Try it live at [censefinance.com](https://censefinance.com) on your phone.

<p>
  <img src="docs/screenshots/start.png" width="190" alt="Cense start screen with Get started and sign-in options">
  <img src="docs/screenshots/card-match.png" width="190" alt="An example card match with reasons and issuer links">
  <img src="docs/screenshots/home.png" width="190" alt="Example Home screen with safe to spend and a next step">
  <img src="docs/screenshots/your-money.png" width="190" alt="Example Your money screen showing how safe to spend is calculated">
</p>

Screens captured December 3, 2026, from the team's demo flow at 390 × 844. These are example amounts and an earlier UI snapshot, not a promise of a card match or current bank calculation.


**Demo platform: the mobile-first web app.** The native iOS target is a buildable SwiftUI shell; it does not yet implement the web app’s flows.

**On this page**

| If you are | Read |
| --- | --- |
| Judging or reviewing the project | [For judges: start here](#for-judges-start-here), [Try it](#try-it), [Where things stand](#where-things-stand-december-4-2026), [Architecture](#architecture) |
| Running it on your laptop | [Local setup](#local-setup), [Run the app and journey tests locally](#run-the-app-and-journey-tests-locally), [Quality checks](#quality-checks) |
| Configuring or operating a feature | [docs/operations.md](docs/operations.md): Ask Penny, safe to spend and the Plaid pilot, reminder emails, Google sign-in, deleting an account, accounts and keys, packages |
| Contributing | [How we work](#how-we-work) and [CONTRIBUTING.md](CONTRIBUTING.md) |

## For judges: start here

Cense is built by our student team as a course project. If you are reading this repository to see how we work, the process is as much the point as the code, and all of it is in the open here:

- **Changes go through pull requests.** The current totals and review history are on GitHub. Each one says what it changed, what was walked through as a student, and which AI tool helped and what a person checked. [Merged pull requests](https://github.com/ithlambelle/cense/pulls?q=is%3Apr+is%3Amerged).
- **Every pull request is reviewed by a teammate who did not write it,** and the review threads stay on the pull request. Good ones to read: [#157](https://github.com/ithlambelle/cense/pull/157) (four review findings fixed before merge), [#169](https://github.com/ithlambelle/cense/pull/169) (card data audited against each issuer's own page), [#148](https://github.com/ithlambelle/cense/pull/148) (fixes from walking the app as five student personas), [#146](https://github.com/ithlambelle/cense/pull/146) and [#150](https://github.com/ithlambelle/cense/pull/150) (fixes from our testathon).
- **Five checks run on every pull request:** `web` (typecheck, lint, unit tests and a production build), `e2e` (38 Playwright journey files, run as a student against a local Supabase stack, with stand-ins for Plaid and Claude), `api-contract` (the OpenAPI contract), `secret-scan` and `ios`. 26 database test files check row level security and that disconnecting a bank empties every bank table.
- **A screen is done when someone used it as a student,** not when it compiles. The rule and the Oct 24 bugs that led to it are in [CONTRIBUTING.md, Testing a screen change](CONTRIBUTING.md#testing-a-screen-change).
- **Card facts come from the issuers.** Every rate and bonus cites the issuer's page and the date it was read, and a weekly job re-reads all of them ([docs/card-data.md](docs/card-data.md)).
- **AI use is disclosed.** The team uses Claude Code throughout; the [AI usage log](docs/ai-usage-log.md) and each pull request's "AI use" section say what it did and what a person checked.

How the work is organized, from story to merge: [CONTRIBUTING.md](CONTRIBUTING.md). Stories and sprints live in our Notion backlog; each story has a GitHub issue.

### Try it

The live app is **[censefinance.com](https://censefinance.com)**. It is built for phones; on a laptop, narrow the window or use your browser's phone view.

1. **Get started** and make an account with your email (you get a sign-in code) or Google.
2. **Take the card quiz.** Your match explains why each card fits, and links to the issuer's own preapproval check and application. Cense never applies for you.
3. **Open a card's page** for its rates, fees and what to watch for, and add it as one you applied for to see Home, reminders and status.
4. **Learn:** tap a question for Penny's checked answer.

### Where things stand: December 4, 2026

This describes code on `main` at `16f2c92`. A merged feature still needs its environment variables and database migrations applied on the deployment being shown.

| Area | Current scope |
| --- | --- |
| Credit guidance | Quiz, card matches with reasons (fit rules v1.4), card pages, preapproval and apply links to each issuer, application tracking and reminders. Card data covers 53 cards. |
| Bank findings | After a student links a bank, Penny reads it and asks "Looks right?" (#137, #156). Two years of history are requested at link (#134) and kept while the bank stays linked (#135); the other party and city are saved (#136). Bank OAuth returns and signed notices are in (#157). |
| Goals and next step | A student picks a goal and gets a plan that sets money aside for it (#147); Home shows one next step chosen by priority rules (#152). |
| Home and setup | Coming up, safe to spend, applied and approved card status, reminders, and the fixes from the persona walks (#148). |
| Penny | Checked education answers, and optional typed questions routed to vetted content (needs server configuration). Animated Penny and lesson illustrations are in review (#160, #163, #164, #170). |
| Recent merges and current work | Application check-ins (#153) and consent wording (#168) are merged. Card matching v1.5 (#155), rules wording (#171), multi-bank support (#190) and the income-driven safe-to-spend revision (#191) remain under review. |
| Native iOS | Placeholder shell only; a successful simulator build does not establish product parity. |

The demo screenshots above address the README illustration request. Larger-component refactoring and native iOS feature work remain outstanding review items.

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
| Backend | TypeScript on Node.js. Next.js route handlers under `/api/v1`, described by `api/openapi.yaml`. Business rules run on the server only. The reminder job runs once a day on Vercel Cron (see [Reminder emails](docs/operations.md#reminder-emails)). |
| Database | Supabase Postgres. Schema changes only through SQL migrations in this repo. Row level security on every table that holds user data. |
| Auth | Supabase Auth with Google and an emailed sign-in code, plus optional password sign-in. The client accepts 6 or 8 digits; hosted code length and expiry are operational settings (see docs/operations.md). Sign in with Apple is planned after Demo Day. |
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
        ios["iOS shell, after Demo Day<br/>Swift and SwiftUI<br/>API integration not implemented"]
    end

    subgraph BE["2. Backend: Next.js route handlers on Vercel"]
        api["REST API /api/v1<br/>TypeScript route handlers<br/>OpenAPI contract"]
        authz["Authorization<br/>checked in server code on every request"]
        rules["Rules engine<br/>eligibility, ranking and fit tiers<br/>runs on the server only"]
        remind["Reminder jobs<br/>each reminder sent once"]
        notify["notify()<br/>email now, push after Demo Day"]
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
        apns["Apple Push, after Demo Day<br/>iOS notifications"]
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
| Plaid | Linked balances and stored transactions for bank findings and safe to spend | Sandbox test banks, or a separately configured and restricted real-bank pilot; see [Production pilot](docs/operations.md#production-pilot). |
| Apple Push Notification service | Planned iOS notifications | Not implemented in the native shell. |
| Anthropic Claude | Routing typed questions to vetted content. It never makes the card recommendation. | Optional server configuration; checked tapped answers work without a model key. |

### Environments

| Environment | Where it runs | Database | Bank (Plaid) |
| --- | --- | --- | --- |
| Local | Your laptop: `npx supabase start`, then `npm run dev:local` | The local Supabase stack in `supabase/`, never a hosted project | Sandbox, or the stand-in the journey tests start |
| Preview | Vercel, one per pull request | cense-preview | Sandbox |
| Staging | Vercel, the `staging` branch at a fixed address, [cense-git-staging-ithlambelles-projects.vercel.app](https://cense-git-staging-ithlambelles-projects.vercel.app) (Vercel sign-in). To update it: `git push origin main:staging --force` | cense-preview | Sandbox |
| Production | Vercel, from `main`, at censefinance.com | cense-dev (the production project); hosted configuration is managed separately | Real banks for the hand-picked pilot |

### Technical risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Google sign-in may not work inside the app once it is saved to the iPhone Home Screen. An installed web app keeps its own storage, separate from Safari, and redirect-based sign-in has reported failures there. | The emailed sign-in code is always offered. A successful desktop or simulator test does not establish installed-iPhone behavior; record Safari and Home Screen checks before relying on Google sign-in in a demo. |
| A signed-in user can reach Supabase's data API directly, without going through our server. | Row level security on every table that holds user data, plus a test in CI (`web/e2e/cross-student.spec.ts`) that signs in as two students and proves neither can read or change the other's records, through the API or straight to the database. Narrowing the default table grants to what the API uses is still open. |
| Card terms and links go stale, so a recommendation could rest on old facts. | Card data lives in typed files in this repo, each card with a last-verified date. It is validated in CI and changes only through a reviewed pull request. |
| The reminder job could send a reminder twice, or stop without anyone noticing. | Each reminder is claimed once by a unique key, so a rerun cannot send it again. Each run pings a Healthchecks.io check (`REMINDER_HEARTBEAT_URL`), which emails the team when a send fails or a day passes with no run (see [Reminder emails](docs/operations.md#reminder-emails)). With the variable unset, nothing alerts. |

### Mentor feedback on the stack

Comments from our mentors on Oct 5, 2026, and what we did with each.

| Mentor | Comment | What we did |
| --- | --- | --- |
| Steven (Slack) | The diagram showed no backend | Redrew it to show the route handlers, rules and reminder jobs. |
| Steven (Slack) | Had you considered Flutter | Staying with Next.js and eventually SwiftUI for higher quality UX at the cost of managing multiple languages and temporarily excluding Android. |
| Steven (meeting) | Wants more backend detail: monolith or microservices, tiers | The diagram above identifies the Next.js route-handler backend and its authorization, rules, reminder and data boundaries. This is one web application, not a set of deployed microservices. |
| Kumar (meeting) | Vercel plus Supabase is right for an MVP; moving to AWS later is common | No change. |

## Local setup

Use **Node.js 24.15.0 or later within 24.x** (`^24.15.0` in `web/package.json` and its lockfile). The repository-root `.nvmrc` and CI select the latest 24.x release. Node 25 is outside the declared range; some locked test dependencies do not support it. npm may only warn about an unsupported engine unless engine-strict is enabled.

```bash
# From the repository root, if using nvm:
nvm install
nvm use
cd web
cp .env.example .env.local
npm ci
# Start the local Supabase stack as described below, then copy its API URL
# and publishable key into .env.local.
npm run dev:local
```

**The full app requires configured Supabase authentication and a migrated database.** Copying `.env.example` alone does not produce a working signed-in demo. Students need a Cense sign-in to save their quiz, cards and budget. Email delivery or the local Mailpit inbox is needed for email-code sign-in; Google sign-in requires an enabled provider and registered redirect URLs.

A real bank login is a separate requirement: it is not needed to exercise the Plaid Sandbox flow. Sandbox uses test credentials such as `user_good` / `pass_good`; a real-bank pilot uses Plaid Link, whose frame handles the bank sign-in rather than a Cense form. The application still needs its own Supabase and, for bank features, Plaid configuration. The variables and rollout prerequisites are documented in [docs/operations.md](docs/operations.md) and `web/.env.example`.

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

## Keeping card data current

Card rewards and sign-up bonuses (`web/src/lib/cards/rewards.ts`) change on the issuer's side without notice. Every Monday the Card data check workflow re-reads each card's issuer page and opens one issue, "Card data check: N cards need a look", listing what no longer matches; the unit tests fail once a promotion passes its `expiresOn` and warn about cards not re-read in 120 days. One person works the issue in about 15 minutes a week: [docs/card-data.md](docs/card-data.md).

## Quality checks

```bash
cd web
npm run check
```

CI runs linting, type checking, tests, a production build, secret scanning, OpenAPI validation, and an iOS simulator build on every pull request and push to `main`.

## How we work

- Branching, pull requests, review and merging: see [CONTRIBUTING.md](CONTRIBUTING.md).
- Project board: the [CENSE backlog in Notion](https://app.notion.com/p/CENSE-e65780cd945383649fc6813e1593290a) holds the user stories, sub-tasks, sprints and status.
- AI Usage Log: [docs/ai-usage-log.md](docs/ai-usage-log.md).

## Running and operating Cense

How each feature is switched on, configured and kept running is in **[docs/operations.md](docs/operations.md)**:

- [Ask Penny](docs/operations.md#ask-penny): checked answers, typed questions and the model key
- [Safe to spend (Plaid)](docs/operations.md#safe-to-spend-plaid): sandbox, the real-bank pilot and its limits
- [Reminder emails](docs/operations.md#reminder-emails): the daily job, sign-in limits, Supabase Auth settings and alerts
- [Google sign-in that names Cense](docs/operations.md#google-sign-in-that-names-cense)
- [Deleting an account](docs/operations.md#deleting-an-account)
- [Accounts and keys](docs/operations.md#accounts-and-keys): who holds each account
- [Installed packages](docs/operations.md#installed-packages)
