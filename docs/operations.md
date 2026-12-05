# Running Cense

How each feature is configured and operated: the switches, keys, database steps and checks behind it. For what Cense is and how the team works, start at the [README](../README.md).

## Contents

- [Ask Penny](#ask-penny)
- [Safe to spend (Plaid)](#safe-to-spend-plaid)
- [Reminder emails](#reminder-emails)
- [Google sign-in that names Cense](#google-sign-in-that-names-cense)
- [Deleting an account](#deleting-an-account)
- [Accounts and keys](#accounts-and-keys)
- [Installed packages](#installed-packages)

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

## Reminder emails

Vercel Cron calls `GET /api/v1/cron/reminders` once a day at 13:00 UTC (`web/vercel.json`; the Hobby plan runs it at some point in that hour, so 8:00 to 10:00 Eastern). The job schedules every card's next reminders, claims the ones due today, at most one per student, sends each through Resend's API and marks it sent. A failed send is tried again the next day, 3 times at most. Each email has one button, Open Cense, which opens Updates (`/updates`), where every sent reminder is also a card the student can act on, snooze or dismiss for the billing cycle; the same run raises the one in-app follow-up 2 days after a statement closes if it was not marked paid. Every email links to Reminder settings (`/settings/reminders`) and has an unsubscribe link and the one-click `List-Unsubscribe` headers. Rules and functions: [api/data-contract.md](../api/data-contract.md).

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
