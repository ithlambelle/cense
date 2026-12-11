# Operations

Created with Claude Code (2026-12-11). How Cense is set up and run: the hosted settings, hand-applied migrations, environment variables, rollbacks and the pilot. Moved here from the README, which describes the product and how to develop it. Every setup step below is done for production and `cense-preview`; it is kept for a new environment and for rollbacks. Key values are never in this repo; `web/.env.example` lists every variable.

## Content Security Policy

Every page has a Content Security Policy with a fresh nonce per response (`web/src/lib/security/csp.ts`, set in `web/src/proxy.ts`): only the scripts Next.js sends with that nonce, and the scripts they load (Plaid Link, PostHog's replay and error scripts), can run, so an injected script cannot. This makes every page render per request (the root layout calls `connection()`). In production and locally the script rule, plugins, `<base>`, form targets and framing are enforced; the allowlists for requests, frames, images, fonts and styles (the app itself, `cdn.plaid.com`, Plaid's API hosts) are report-only. On Vercel previews (`VERCEL_ENV=preview`) the script rule is report-only too, so Vercel's toolbar still loads. API routes get no page policy (the unsubscribe page sets its own); images and `/_next/static` get `frame-ancestors 'none'` from `web/next.config.ts`. Browsers send breaches to `POST /api/v1/csp-report`, which logs one `csp_violation` line with the rule, the blocked origin and the page path (never a query string). To check a preview: `curl -sI <preview URL>/sign-in` shows a `content-security-policy-report-only` header with `script-src 'nonce-...'` and a `content-security-policy` header without `script-src`; then walk Safe to spend's connect step (real Plaid sandbox Link) and a few screens with analytics on, with the browser console open. Any `[Report Only]` line not about vercel.live or vercel.com is a gap, and also shows as `csp_violation` in the deployment's logs. With none, set `ENFORCE_FULL_POLICY` to true. A new third-party script, frame or API host must be added in `csp.ts`; `web/e2e/content-security-policy.spec.ts` fails on any breach. Zod runs jitless in the browser (`web/src/lib/zod-jitless.ts`) because the policy allows no eval.

## Deleting an account: settings and rollback

If a setting is missing, the cleanup migration is not applied (the route answers 503), or a step fails, nothing of the account is deleted and the student can try again. On Vercel Production it needs `SUPABASE_SERVICE_ROLE_KEY`, `POSTHOG_PERSONAL_API_KEY` (only the `person:write` scope) and `POSTHOG_PROJECT_ID` (see `web/.env.example`); the cleanup uses the Plaid settings and `PLAID_TOKEN_KEY` already set for safe to spend.

- Before rolling back the cleanup queue, run `supabase/rollbacks/20261118200000_disconnect_never_blocked.down.sql` first, so Disconnect stops queueing.
- To roll back, first revert the app to synchronous unlink, then run `supabase/rollbacks/20261109160000_plaid_account_cleanup.down.sql`. It locks account deletion and refuses to remove anything while the cleanup queue contains a token. Drain it first; never discard queued tokens.
- `supabase/migrations/20261109160000_plaid_account_cleanup.sql` was applied by hand in the Supabase SQL editor: production got it on 2026-11-09, before the code that calls it, and cense-preview on 2026-11-18. Merged without it, Delete my account answers 503.

## Reminder emails: setup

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

To run it by hand: `curl -H "Authorization: Bearer $CRON_SECRET" https://<app>/api/v1/cron/reminders`. It answers with counts only: `claimed`, `sent`, `failed`, `unconfirmed` (sent but not marked), `deferred` (out of time, sent next run) and `abandoned` (failed for the third time, never tried again). Running it again the same day does not retry a failed send; that waits for the next day.

### Sign-in limit key, in order

1. Paste `supabase/migrations/20261121210000_keyed_auth_throttle.sql` and `supabase/migrations/20261126150100_sign_in_code_checks.sql` (cense-preview, then production). Harmless on their own: the deployed code does not call them yet. Code that calls `auth_code_check` refuses every code check (503) until the second one is in.
2. Set `AUTH_THROTTLE_KEY` on Production and Preview, then deploy the code that calls `claim_auth_attempt_hashed`.
3. Once that deploy is live, paste `supabase/migrations/20261121210100_retire_unkeyed_auth_throttle.sql`. On cense-preview, first rebase or merge every open branch onto this change: a preview still on the old code refuses code and password sign-ins once the retire step is in.

Rolling back after step 3: run `supabase/rollbacks/20261121210100_retire_unkeyed_auth_throttle.down.sql` first, then roll back the app (Vercel Instant Rollback included), then `supabase/rollbacks/20261121210000_keyed_auth_throttle.down.sql` and `supabase/rollbacks/20261126150100_sign_in_code_checks.down.sql`.

### Alert when the job fails or stops

Every run the job accepts pings `REMINDER_HEARTBEAT_URL`: `/start` as it begins, the URL itself when nothing failed, `/fail` when a send failed, an email was sent but not marked, or the job could not run (a missing variable, the database). The ping's body is the run's counts or the error's name, never anything about a student. A run refused for a wrong `CRON_SECRET` pings nothing, so a missing secret shows up as a missed run.

Healthchecks.io is the default (its free Hobbyist plan monitors 20 jobs). To set it up (Ben, about 5 minutes):

1. Sign up at healthchecks.io with the team's shared account, not a BU address.
2. Add a check named `cense reminders`. Schedule: Simple, Period 1 day, Grace 2 hours (Vercel Hobby fires the cron at any point in the 13:00 UTC hour, so two runs can be up to 25 hours apart).
3. Integrations: email, to the people who should hear about it.
4. Copy the check's ping URL into `REMINDER_HEARTBEAT_URL` on Vercel (Production only), then redeploy.
5. Run the job by hand once (above) and check the check turns green.

Another service that takes a ping URL with `/start` and `/fail` works the same way. With the variable unset, nothing is pinged and nothing alerts.

## Ask Penny: setup

Setup (done for production; kept here for a new environment):

- Apply `supabase/migrations/20261025160000_penny_asks.sql` in the Supabase SQL editor, then `20261117110000_security_quotas.sql`, which makes the claim service role only.
- `SUPABASE_SERVICE_ROLE_KEY` is set on Vercel wherever typed questions should work (Production, and Preview with the preview project's key if pull request previews should answer them). Without it the server cannot claim a question and answers 503 `penny_unavailable`.
- The repository owner sets up the `penny-eval` environment once, since that workflow runs a pull request's own code with a real key (Settings, Environments, New environment, name `penny-eval`): tick Required reviewers and add the owner (and Ben, so the owner's own pull requests can be approved by someone else), tick Prevent self-review, leave Allow administrators to bypass unticked, leave Deployment branches and tags at No restriction (pull request runs need it), and add the environment secret `ANTHROPIC_API_KEY`. Then delete any repository secret named `ANTHROPIC_API_KEY` (Settings, Secrets and variables, Actions): a repository secret can be read by any workflow on any branch, so it would undo the gate. Before approving a run, read the pull request's whole diff, `package.json` and workflow files included.
- Add `ANTHROPIC_API_KEY` on Vercel (Project Settings, Environment Variables, Production, and Preview only if pull request previews should answer typed questions too), redeploy, and set a monthly spend limit for the key's workspace in the Anthropic Console. Until then Learn and Ask Penny show no field to type a question (it could only say Penny is unavailable); starters, topic pages and tapped answers work.

## Safe to spend: setup

Setup (done for production and `cense-preview`; kept here for a new environment):

- Apply `supabase/migrations/20261025210000_bank_link_safe_to_spend.sql` by hand in the Supabase SQL editor, after the reminder sender migration. It is safe to run again.
- For This month, `supabase/migrations/20261113120000_your_money_budget.sql` (after `20261113000000_plaid_transactions_item_binding.sql`), the same way. Until it is applied, This month fails to load; Today and Accounts work.
- Then `supabase/migrations/20261114120000_income_counts_family_money.sql`, the same way. Until it is applied, This month loads but its Income leaves out money from family (family money counts as income).
- Add these on Vercel (Project Settings, Environment Variables), then redeploy. Until all four are set, safe to spend is hidden and its API answers 503.
- For production only, also apply `supabase/migrations/20261125120000_plaid_pilot.sql` the same way, before `PLAID_ENV` is set to `production`. Safe to run again; the sandbox never calls it.

| Variable | Where it comes from |
| --- | --- |
| `PLAID_CLIENT_ID` | Plaid dashboard, Developers, Keys. |
| `PLAID_SECRET` | The same page, the secret for the same environment as `PLAID_ENV`. Mark it Sensitive. |
| `PLAID_ENV` | `sandbox`, or `production` for the pilot (below). One per deployment: the production deployment for the pilot, staging and previews on `sandbox`. |
| `PLAID_TOKEN_KEY` | `openssl rand -base64 32`, a different one per environment. Mark it Sensitive and keep a copy in the team password manager: changing or losing it makes every stored token unreadable (students link again). |

## Safe to spend: journey tests

Locally and in CI the journey tests (`web/e2e/safe-to-spend.spec.ts`) never call Plaid: they start a stand-in on :3597 (`web/e2e/support/fake-plaid.ts`) and answer Link's script in the browser. Start the app for them with `PLAID_CLIENT_ID=e2e-client PLAID_SECRET=e2e-placeholder PLAID_ENV=sandbox PLAID_BASE_URL=http://127.0.0.1:3597` and a `PLAID_TOKEN_KEY` in `web/.env.local`, as the `e2e` job does.

## Production pilot: running it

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
