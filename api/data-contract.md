# MVP1 backend data contract

This is the handoff between the API branch and the database branch. SQL migrations,
row level security policies, and Supabase project setup belong to the database
owner. The API uses the student's Supabase Auth UUID as `student_id` and always
queries as that student, never with a service role key, except in the
server-only cases listed under "Authorization and response rules".

## Required tables

| Table | Required columns | API behavior |
| --- | --- | --- |
| `profiles` | `student_id` UUID primary key, `time_zone` text, `updates_seen_at` timestamp nullable, `reminders_unsubscribed_at` timestamp nullable, `remind_statement_closing`, `remind_payment_due`, `remind_check_autopay` booleans (default true), `welcomed_at` timestamp nullable, `budget_checked_at` timestamp nullable, `created_at`, `updated_at` | A profile belongs to `auth.users.id`. Use an IANA time zone for reminder scheduling; an unknown name falls back to America/New_York. Unsubscribing stops every reminder email; each kind can also be turned off. `welcomed_at` is when the student finished the first sign-in welcome (`PUT /me/welcome`); null sends them to it from `/start` (`20261119100000_profiles_welcomed_at.sql`). `budget_checked_at` is when they last tapped Looks right after Penny read their bank (`PUT /me/budget-check`), for Home's next step; null means not yet (`20261125130000_profiles_budget_checked_at.sql`). Students read their profile and change only `remind_statement_closing`, `remind_payment_due`, `remind_check_autopay`, `reminders_unsubscribed_at`, `analytics_opted_out_at`, `welcomed_at` and `budget_checked_at`; they cannot add or delete one (`handle_new_student` makes it) or set `time_zone`, which nothing saves yet (`20261117100000_security_db_limits.sql`). |
| `quiz_drafts` | `student_id` UUID primary key, `answers` JSONB, `updated_at` | One resumable draft per student. Partial answers are allowed. `answers` is at most 8 KB as JSON text (a full draft is about 260 bytes). |
| `recommendations` | `id` UUID primary key, `student_id` UUID, `card_id` text (null when no card fits, with `fit_tier` not_yet), `fit_tier` text, `reason` text, `answer_snapshot` JSONB, `result_snapshot` JSONB, `created_at` | Store the exact server-generated result and inputs shown to the student. Never let the client write a recommendation directly. `save_recommendation` refuses (22023) an answer snapshot over 8 KB, a result snapshot over 64 KB (all 53 cards is about 4.2 KB), a reason over 1,000 characters, and a card id or version over 100, and refuses (54000) a 21st save in 24 hours; the results page logs a failed save and never shows it. |
| `issuer_clicks` | `id` UUID primary key, `student_id` UUID, `card_id` text, `kind` text, `clicked_at` | Append one row for each preapproval or apply click. A click is not an application. `card_id` at most 100 characters; at most 50 clicks per student in any 24 hours (54000 past that); `clicked_at` is always the server's time. A click that cannot be recorded never stops the student: the API still answers the issuer's address. |
| `card_applications` | `id` UUID primary key, `student_id` UUID, `card_id` text nullable, `card_name` text nullable, `source` text, `status` text, `credit_limit_cents` bigint nullable, `applied_at` timestamp nullable, `rejected_at`, `denial_reason` text nullable, `denial_reason_note` text nullable (at most 200 characters, never sent to analytics), `autopay_status` text (`on`, `off`, `unknown`), `autopay_updated_at`, `autopay_payment_type` text nullable (`statement_balance`, `minimum`, `fixed_amount`; only while autopay is `on`, what the student said, never an amount), `spend_limit_cents` bigint nullable (the monthly spend limit the student saved; above zero, at most `credit_limit_cents` when one is saved, approved cards only), `statement_closing_day` and `payment_due_day` (1 to 31) nullable (filled from the bank on refresh when the student has exactly one approved card, both days are empty, the linked bank is that card's bank and it has exactly one credit card with Liabilities: `web/src/lib/plaid/liabilities.ts`, US-15; nothing else from Liabilities is stored), `card_set_up_at` (server-set), `updated_at` timestamp, `created_at` | A student may have several card records. Status is `applied`, `approved`, or `rejected`. Leaving `rejected` clears the denial reason and note. Leaving `approved`, or a credit limit below the spend limit, clears the spend limit, and the PATCH that clears it also deletes the card's `spend_limit` plan step. At most 25 records per student, whatever their status (54000 past that, which POST answers as `409 limit_reached`; a real student tracks one to three). `card_id` at most 100 characters and `card_name` at most 160, as in the API. Students add only `student_id`, `card_id`, `card_name`, `source`, `status`, `credit_limit_cents`, `applied_at` (POST), change only `status`, `credit_limit_cents`, `spend_limit_cents`, `denial_reason`, `denial_reason_note`, the two days, `autopay_status`, `autopay_updated_at`, `autopay_payment_type` (PATCH), and never delete one (`20261117100000_security_db_limits.sql`). |
| `reminders` | `id` UUID primary key, `student_id` UUID, `card_application_id` UUID, `kind` text (`statement_closing`, `payment_due`, `check_autopay`, `reapply`), `occurrence` date, `due_at`, `claimed_at`, `attempts`, `attempted_at` (the last send attempt), `sent_at`, `acted_at`, `read_at`, `snoozed_until`, `dismissed_at`, `follow_up_at` (in-app state, empty until sent; `follow_up_at` only for `statement_closing`), `created_at` | One row per reminder email, unique on card, kind and occurrence. Once sent it is also an in-app card in Updates: students mark it read, snooze it or dismiss it for its billing cycle only through `snooze_reminder`, `dismiss_reminder` and `mark_reminders_read`, which check it is theirs and sent (`snooze_reminder` also checks the API's rule: the snooze day, on the student's calendar, is not before today and not after the date the reminder runs out on, or at most 2 days out when it has none); the cron job sets `follow_up_at` once through `raise_reminder_follow_ups`. The database schedules them (`refresh_reminders`) from the card's days and the student's time zone; students only read them, set `acted_at` on a sent one, and pick the day of the reapply reminder through `create_reapply_reminder`. Only the send job (service role) claims and marks them sent, through `claim_due_reminders`, `mark_reminder_sent` and `release_reminder_claim`. |
| `plan_steps` | `student_id` UUID, `card_application_id` UUID, `plan` text (`first_month`, `denial`), `step` text, `completed_at`; primary key (card, plan, step) | One row per finished plan step; undo deletes it. first_month steps are `planned_purchase` (kept for saved rows), `spend_limit`, `payment_reminder` (autopay reads `autopay_status`); denial steps are `read_letter`, `check_reports`, `pause_applications`, `build_credit`, `reapply`. A first_month step needs an approved card, a denial step a rejected one. |
| `bank_links` | `student_id` UUID primary key, `institution_name`, `status` (`active`, `reconnect_needed`, `relink_needed`), `linked_at`, `refreshed_at` nullable, `set_aside_cents` bigint, `answered_at` nullable | One bank per student (US-12): Plaid's sandbox, or in production a real bank for pilot students only (`20261125120000_plaid_pilot.sql`). Students read it and change only `set_aside_cents` and `answered_at` (through `save_safe_to_spend_answers`). Created by `save_bank_link`, kept current by `save_bank_balances` and `mark_bank_link_status`, deleted on Disconnect by `disconnect_bank_link(done_item_ids)` (`20261118200000_disconnect_never_blocked.sql`), which deletes what `delete_bank_link` deletes (the token row, which takes the transactions, and this row, which cascades to the tables below). Disconnect asks Plaid to remove the Item first (`removeBankLinksForStudent`, waiting up to Plaid's 10-second timeout), then always deletes. The app lists the Items that are done (Plaid confirmed them removed or already gone, or the token cannot be opened); every other Item of the caller's is queued in `plaid.account_cleanup` in the same step, so a Plaid outage never blocks Disconnect and a call that lists too little never leaves a live Item without its token (Figma E3, Ben, Nov 18). When an Item would be queued and the student already has 3 or more rows waiting there, it raises 54000 and changes nothing; `DELETE /bank-link` answers `429` `disconnect_limit`. A Disconnect that queues nothing is never refused. Before that migration is applied the app falls back to `delete_bank_link`, and Plaid down still changes nothing. Account deletion queues its encrypted token atomically with auth deletion, so a Plaid outage never holds the account open. |
| `bank_balances` | `student_id` UUID, `position`, `name`, `mask` (up to 4 letters or digits) nullable, `kind` (`cash`, `card`, `other`), `balance_cents` bigint; primary key (student, position) | The accounts read at the last refresh, replaced each time. Loans and investments are never stored. Students read them only. |
| `bill_coverage` | `student_id` UUID, `bill` (`rent`, `phone`, `tuition`, `groceries`, `car`), `covered_by` (`me`, `family`, `split`, `none`), `monthly_cents` (only for me and split); primary key (student, bill) | The student's own answers, read and written by them. |
| `plaid.transactions` | `student_id` UUID, `transaction_id`, `account_id`, `posted_on` date, `amount_cents` bigint (Plaid's sign: positive is money out), `pending`, `category`, `category_detailed`, `merchant_name` (up to 100 characters), `description` (the bank's own line, Plaid's `name`, up to 200 characters; it can name the person on the other side) and `payment_app` (`venmo`, `zelle`, `cash_app`, `paypal` or `apple_cash`, from Plaid's counterparties or the names; both since `20261116000000_plaid_transaction_descriptions.sql`); primary key (student, transaction) | US-14. In the `plaid` schema, no grants to students. Only the last 180 days are kept: older rows are never saved and `purge_old_plaid_transactions()` deletes them daily from the reminders cron (service role only). At most 10,000 rows per student. Written only by `apply_plaid_transactions_sync(item, starting cursor, …)`, which saves nothing and answers false unless the student's linked Item and saved cursor are still the ones the sync started from (`20261113000000_plaid_transactions_item_binding.sql`); students read monthly totals through `spending_by_category` and `income_by_month`, and their own recent rows (posted date, amount, categories, merchant name, description, payment app; never another student's) through `my_recent_transactions(days)`, which Penny's reading after a link uses to answer the setup questions on the server (`20261121120000_my_recent_transactions.sql`); none of it goes to an AI model. Which money in is income and which money out is spending lives in one place, `plaid.is_income(row)` and `plaid.is_spending(row)` (`20261116000000_plaid_transaction_descriptions.sql`), which the totals functions call. Income counts money marked INCOME, deposits with or without a name, and transfers in that the bank's description says came from someone ("ZELLE PAYMENT FROM DAVID ROSS"), or, with no description, that name a sender who is not a payment app; never the student's own transfers ("FROM CHK 1234", or the same amount leaving another linked account within 3 days), savings, investments, loans or payment app cash-outs (D34, D37, D38). Money out is spending when it is cash, any payment app payment, a payment the description says went to someone, or has a merchant name and is not a general account transfer (D43). Deleted with the Item. |
| `budget_amounts` | `student_id` UUID, `line` (`income` or a Cense spending category: `groceries`, `eating_out`, `rent_and_bills`, `transportation`, `school_supplies`, `entertainment`, `subscriptions`, `shopping_and_personal_care`, `health`, `travel`, `other`, `student_loans`), `amount_cents` bigint (0 to 100,000,000), `updated_at`; primary key (student, line) | US-12, Your money's This month tab. The number a student typed over the bank's for one line; a line with no row follows the bank. Students read and write only their own rows (row level security). References `bank_links`, so disconnecting and deleting the account delete it. Saving is not here: it is `bank_links.set_aside_cents`. The bank's numbers come from `spending_by_detailed_category(month)` (`20261113120000_your_money_budget.sql`): the caller's posted totals for one calendar month by Plaid detailed category, money out and money in apart; `web/src/lib/budget/categories.ts` maps them to Cense's categories, leaves out income, own transfers and card payments, counts cash taken out, payment app payments (Venmo, Zelle, Cash App, PayPal, named or not) and payments to a named person as Other (the function already drops moves to savings or investments, transfers out with no name, general transfers that are not a payment app, and transfers matched by money into another of the student's accounts), and nets refunds (D35). |
| `goals` | `student_id` UUID primary key, `preset` (`emergency_fund`, `pay_off_card`, `trip`, `car`, `home`, `other`), `name` text (1 to 40 characters), `amount_cents` bigint (1 to 100,000,000), `target_date` date, `monthly_cents` bigint (0 to `amount_cents`), `created_at`, `updated_at` | US-17, Pick a goal and Your plan: the one thing a student is saving for (one per student for the demo; saving again replaces it). `other` is Something else, named by the student; there is no Start investing. The plan is fixed when the goal is saved and kept until it is edited: `target_date` is the student's date or 6 months from the save, and `monthly_cents` the amount over the whole months left then, rounded up to the cent. Students read, add, change and delete only their own row, and never write the times (`20261126150200_goals.sql`). Deleting the account deletes it; disconnecting a bank keeps it. |
| `plaid.items` | `student_id` UUID primary key, `item_id` unique, `token_ciphertext`, `created_at` | In the `plaid` schema, which the Data API does not serve; no grants to students; row level security on with no policies, as on every `plaid` table (`20261117110000_security_quotas.sql`), so only the security definer functions, which run as the table owner, read it. `save_bank_link` refuses (22023) a value not shaped like a sealed token. The access token is stored only as AES-256-GCM ciphertext made by the app (`PLAID_TOKEN_KEY`). `bank_link_secret()` returns the caller's own ciphertext to the server routes, which decrypt it; it never reaches the browser. |
| `pilot.plaid_students` | `student_id` UUID primary key, `allowance` (default 1), `claimed`, `added_at` | Production Plaid pilot allowlist, in the private `pilot` schema the Data API does not serve (`20261125120000_plaid_pilot.sql`). Added, removed and given more allowance by hand in the SQL editor; no API role, service role included, has any grant. Deleted with the account (cascade). The sandbox never reads it. |
| `pilot.plaid_item_budget` | `id` (always 1), `budget` (default 0), `used` | The most production Plaid Items the app may ever make (set by hand) and how many it has tried to make. One row, no student data; `used` never goes down. `plaid_pilot_access()` answers `open`, `full` or `none` for the caller only, taking nothing; `claim_plaid_item_slot()` takes one slot of the caller's allowance and of the budget together, under row locks, right before a public token exchange, and never gives it back. Neither takes a number from the caller. |
| `plaid.account_cleanup` | `id`, `student_id`, `item_id`, `token_ciphertext`, `created_at`, `retry_at`, `claim_id`, `attempts` (claims, informational), `unreadable_failures`, `gave_up_at` | Private queue populated by the BEFORE DELETE trigger on `auth.users`, and by `disconnect_bank_link` on Disconnect, for each of the caller's Items not listed as done (Plaid did not confirm it removed), at most 3 rows per student (`20261118200000_disconnect_never_blocked.sql`). Its rows are retried and given up exactly like a deleted account's. Only the encrypted token and its student/item encryption binding survive account deletion or Disconnect; no auth foreign key, bank details or transactions. No direct access, including service role. Service-only claim/finish functions lease at most five rows for 15 minutes; failed work retries after a day. The app passes why a removal failed to `finish_plaid_account_cleanup(id, claim, removed, reason)` (`20261117110000_security_quotas.sql`): `undecryptable` (the token does not open with the configured key) adds to `unreadable_failures`, and the 5th in a row gives the row up (`gave_up_at`): it stays encrypted for an operator and is never claimed again. The claim's `gives_up_if_unreadable` tells the cron to log `plaid_cleanup_gave_up` once and count it in `plaidCleanup.gaveUp`; that run fails the cleanup check once, later runs stay green. `plaid_error` and `not_configured` are retried every day for ever and keep failing the check; a `plaid_error` also resets `unreadable_failures`, since the token opened. Claims alone (a crashed worker) count nothing. To retry a given-up row, for example after fixing a missing or rotated `PLAID_TOKEN_KEY`, set `gave_up_at` to null, `unreadable_failures` to 0 and `retry_at` to now. Successful or already-completed Plaid removal deletes the queue row. |
| `penny_asks` | `id` bigint identity, `student_id` UUID (no foreign key), `asked_at` | One row per typed question sent to Ask Penny's model, never the question. Students cannot read or write it; `claim_penny_ask(p_student_id)`, service role only, checks the limits (20 per student and 300 across all students, each in the last 24 hours), records the question and returns `ok`, `student_limit` or `daily_limit`. The server calls it with the id of the student in the verified session (`web/src/lib/api/quota.ts`). Rows keep only the id and the time, outlive account deletion so deleting cannot reset a count, and are deleted once two days old, by each claim and by `purge_old_quota_rows()` (service role only) from the daily reminders cron (`20261117110000_security_quotas.sql`). |
| `confirmation_email_sends` | `id` bigint identity, `student_id` UUID (no foreign key), `sent_at` | One row per reminder confirmation email sent. Students cannot read or write it; `claim_confirmation_email(p_student_id)`, service role only, allows 5 per student and 100 across all students in the last 24 hours, records the send and returns true, or false to skip the email (the save still succeeds). Called by the server like `claim_penny_ask`. Same retention: only the id and the time, outlives account deletion, deleted once two days old by each claim and by the daily `purge_old_quota_rows()` (`20261116090000_confirmation_email_limit.sql`, `20261117110000_security_quotas.sql`). |

`created_at`, `updated_at`, `clicked_at`, and `applied_at` are UTC timestamptz
values. IDs are random UUIDs. The database should cascade student-owned records
on account deletion. The database prevents duplicate active records for the same
identified card while allowing a rejected card to be applied for again. Only an
approved card may have a credit limit.

Card setup (closing day, due day, credit limit, autopay and its payment type, spend limit) is saved through
`PATCH /api/v1/applications/{id}`. Saving the days, the status or autopay
re-plans that card's reminders.

Quiz drafts use the fit-rules answers: `under21`, `incomeBand`, `student`,
`standing` (including `not_sure`), `recentDenial`, and `canDeposit`, plus goal
and the optional spending answer: `spendingCategories` (one or two of
`food_and_dining`, `groceries`, `gas_and_rides`, `travel_home`,
`shopping_and_subscriptions`) and `spendingBand` (`under_200`, `200_to_500`,
`over_500`). The spending answer never decides fit and is never sent to
analytics; since fit rules v1.3 (2026-11-07) estimated year-one value breaks
the last ties in the card order. A draft without it is still complete. The unused
`monthlySpendingCents` stays for older drafts. The draft is partial until the
student finishes the quiz. A saved recommendation's `card_data_version` covers
the card facts and each card's rewards, since rewards now change the order. Card records carry the published eligibility fields, the issuer's
conditions, a `catalogRole` (only `recommend` cards are tiered; `explore` cards
are for browsing) and `eligibilityEvidence`, which gives each fact a basis
(`issuer`, `silent`, `estimate` or `decision`), its source URLs and a
verification date. The catalog holds 53 cards read from issuer pages, and
review sites for estimates, on 2026-10-15; 13 are `recommend`.

## Authorization and response rules

- Enable row level security on every student table. Grant access only where its
  owner column equals `auth.uid()` for the current signed-in student.
- Every protected route verifies the Supabase user before querying. Return
  `401` for an absent or invalid session and `404` for another user's record.
- The API never uses the service role key in student routes. Exceptions, each
  through the service client in `web/src/lib/supabase/service.ts` (server
  only) and each doing only what is listed: the database functions made for
  it, never a table, apart from the Analytics switch read and the account
  deletion named below.
  - The daily cron job (`GET /api/v1/cron/reminders`), which has no student
    session at all: reminder emails (`refresh_all_reminders`,
    `claim_due_reminders`, `mark_reminder_sent`, `release_reminder_claim`),
    in-app follow-ups (`raise_reminder_follow_ups`), the bank transaction purge
    (`purge_old_plaid_transactions`), the limit count and sign-in attempt
    record purge (`purge_old_quota_rows`), and deleted-account Plaid cleanup
    (`claim_plaid_account_cleanup`, `finish_plaid_account_cleanup`). Before
    sending a server analytics event it reads the student's
    `profiles.analytics_opted_out_at` (the Analytics switch), and sends nothing
    for a student who turned it off or when the read fails.
  - The unsubscribe link (`/api/v1/reminders/unsubscribe`), opened by a student
    who is not signed in, so a signed token stands in for the session:
    `unsubscribe_reminders`, then the same Analytics switch read.
  - Account deletion (`DELETE /me`): `plaid_account_cleanup_ready` to check the
    cleanup trigger, then the Auth admin call that deletes the authenticated
    student's own auth record.
    The auth trigger queues encrypted Plaid cleanup in the same transaction as
    deletion.
  - Sign-in limits (`web/src/lib/auth/throttle.ts`): the sign-in routes
    (`/auth/email`, `/auth/email/verify`, `/auth/password/signup`,
    `/auth/password/signup/confirm`, `/auth/password/signin`,
    `/auth/password/reset` and `POST /auth/password/reset/verify`) call
    `claim_auth_attempt_hashed(action, email_ip_hash, email_hash, ip_hash)`
    and, for code checks, `auth_code_check(step, email_hash, ip_hash, send_ms)`, and
    nothing else, before anyone is signed in, with keys the server makes
    as HMAC-SHA256 with `AUTH_THROTTLE_KEY`, so the database never sees the
    email or IP. It counts tries in `auth_throttle_events`, which only that
    function and the daily purge touch. Each row holds only that keyed hash
    (of the email, email and IP, or IP), the bucket and the time; the daily cron's
    `purge_old_quota_rows()` deletes rows older than a day
    (`20261119090000_purge_auth_attempts.sql`), so none stays more than 2 days
    and 1 hour on days the job runs. Per email and IP together, over 10
    minutes: 5 emails sent, 10 code checks, 10 password tries (and 20 code
    checks a day). Per email alone: 30 emails and 50 password tries per 10
    minutes, 50 code checks a day. Per IP: 300 emails and 600 checks per 10
    minutes. Emails are counted lowercased, trimmed and without a +tag; IPv6 by
    its /64; the IP is Vercel's `x-forwarded-for`, trusted only on Vercel. The
    tight limits are per email and IP so nobody can use up another student's
    tries from their own address. What is left: an attacker with many
    addresses can still reach the per-email ceilings and block that email for
    up to 10 minutes (up to a day for code checks, which takes at least 3
    addresses); Google sign-in is never blocked. Past a limit the route answers
    `429` `rate_limited`, "Too many tries. Try again in N minutes." (or hours),
    with `Retry-After`, before Supabase is called. A refused try is not
    counted. Each code check (`/auth/email/verify`,
    `/auth/password/signup/confirm`) is also counted against the code
    (`20261126150100_sign_in_code_checks.sql`): after 5 checks of one email's
    code, by the email alone (lowercased and trimmed, +tag kept, as Supabase
    keys accounts), the route answers `401` `code_used_up`, "Too many wrong
    codes. Tap Resend email for a new one.", even for the right code, until a
    new code is sent (`/auth/email`, or a sign-up that sends one; a reset
    email does not count). The new code clears only checks made before its
    send began. Per IP, 60 wrong codes per 10 minutes across all emails, then
    `429` `rate_limited`; a right code does not count. The place is taken
    before Supabase checks the code, so parallel guesses cannot pass the
    count. These limits cover the app's routes only: Supabase Auth's own
    `/auth/v1/verify` can be called directly with the public key, so its
    dashboard settings (README, "Sign-in limit key, in order") still matter.
    When the count cannot be checked (the call fails or takes over 3
    seconds, or production has no key), code and password checks answer `503`
    `sign_in_busy`, "Sign-in is busy right now. Try again in a minute.", and
    emails and reset links go ahead; both are logged.
  - Ask Penny and confirmation email limits (`web/src/lib/api/quota.ts`):
    `claim_penny_ask` and `claim_confirmation_email`, with the id of the
    student in the verified session, so a student cannot call the claims
    directly and use up the shared allowance for everyone.
- Opening a reset link cannot protect a student who is signed out: if they
  tap Continue on a link someone else asked for, they are signed in to that
  person's account. Set a new password names the account's email, so they can
  see it is not theirs; that is the guard.
- Money is integer cents. Timestamps in API responses are UTC ISO 8601 strings.
- Errors use `{ "error": { "code": string, "message": string, "details"?: unknown } }`.
- Responses containing student data send `Cache-Control: no-store`.

## API handoff

| Endpoint | Role |
| --- | --- |
| `POST /api/v1/auth/email`, `POST /api/v1/auth/email/verify` | Send and verify an email code: 6 digits, or 8 once Supabase is set to 8 (`web/src/lib/auth/email-code.ts`). When the code is what confirms the account, any password set before it is replaced with a random one and other sessions end. |
| `POST /api/v1/auth/password/signup`, `POST /api/v1/auth/password/signin` | Optional password account creation and sign-in. Sign-up gives the same answer whether or not the email has an account; an existing account is emailed a sign-in code instead. |
| `POST /api/v1/auth/password/signup/confirm` | Confirm a password sign-up with the emailed code. When this code is what confirms the account, set the chosen password and end other sessions. An account confirmed earlier keeps its password and sessions and answers `passwordChanged: false`. |
| `POST /api/v1/auth/password/reset`, `POST /api/v1/auth/password/reset/confirm` | Request a reset email (its link, built from `APP_BASE_URL`, opens `/reset-password/confirm`) and set a password with an authenticated session. |
| `POST /api/v1/auth/password/reset/verify`, `GET /api/v1/auth/password/reset/verify` | POST, from the confirm screen's Continue button, verifies the reset link (`tokenHash` or `code`) and starts its session; `409` `signed_in_as_other` when a different account is signed in in that browser, whose session is left as it was. GET verifies nothing and only forwards an older link to the confirm screen, so opening a link never signs anyone in. |
| `GET /api/v1/auth/google`, `GET /api/v1/auth/callback`, `POST /api/v1/auth/logout` | Google sign-in, PKCE callback, and logout. |
| `GET /api/v1/me` | Verify the session and return the student ID and email. |
| `GET /api/v1/cards`, `GET /api/v1/cards/{id}` | Public curated card catalog. Card facts and issuer links live in typed repository files. |
| `GET /api/v1/quiz`, `PUT /api/v1/quiz` | Read and save a resumable partial quiz. |
| `GET /api/v1/recommendations/latest`, `POST /api/v1/recommendations` | Read or compute and save the server-generated result. |
| `POST /api/v1/issuer-clicks` | Record a click on an issuer preapproval or apply link. `201` with the saved click; `200` with the same address and a null `id` and `clickedAt` when it could not be recorded, so the student still reaches the issuer. |
| `GET /api/v1/applications`, `POST /api/v1/applications` | List and add tracked cards (the short `Application` shape). POST answers `409 already_exists` for a card already tracked and `409 limit_reached` at the card limit. |
| `GET /api/v1/applications/{id}`, `PATCH /api/v1/applications/{id}` | One card with its denial reason and note, autopay, the autopay payment type (`autopayPaymentType`), the spend limit (`spendLimitCents`) and closing and due days (`ApplicationDetail`). PATCH takes any of those fields plus status and credit limit; a limit and the days need an approved card, a reason and note a rejected one, a payment type autopay on (autopay off or unknown clears it), a spend limit an approved card and at most the credit limit (400 otherwise). |
| `GET /api/v1/applications/{id}/plans/{plan}`, `PUT` and `DELETE /api/v1/applications/{id}/plans/{plan}/steps/{step}` | Read, mark done and undo first-month and denial plan steps. |
| `GET /api/v1/reminders`, `POST /api/v1/reminders` | List the student's reminders (sent and upcoming, with `remindOn` on their calendar), and set the reapply reminder for a denied application, tomorrow to a year out, through `create_reapply_reminder`. The `201` carries the reminder and `confirmation` (`sent`, `skipped` or `failed`) for its confirmation email. |
| `POST /api/v1/applications/{id}/reminder-confirmation` | Emails the student a confirmation of an approved card's payment reminders, called after its statement and due days are saved or changed. It reads the unsent reminders the database scheduled for the card and keeps the ones the daily job would send (each kind's switch; no due-date or autopay-check email while autopay is on; the autopay check only for a card got through Cense), then names them with the card's next closing and due dates, never a send day. One email per save of the days, keyed to the card's `updated_at`; not a reminder row, so it does not count toward the one-email-a-day limit. Answers `confirmation`: `sent`, `skipped` or `failed`; `409` until the card is approved and both days are saved. |
| `GET /api/v1/budget`, `PUT /api/v1/budget/lines/{line}`, `DELETE /api/v1/budget/lines/{line}` | Your money, This month (US-12): the last full calendar month's income (`income_by_month`), spending by Cense category, the part of each bill from the safe-to-spend answers that the bank did not show that month added to its line (`answers` on each line, with `seenCents`, the part the bank showed, and `sentCents`, money sent to people still unmatched when the bill was checked: spending net of refunds in the bill's own Plaid detailed category hides the bill, spending where it often lands, such as a superstore for groceries, counts toward it in part, and money sent to people or payment apps counts only when it covers the rest of the bill, largest bill first; each dollar the bank shows is matched to at most one bill, but a transfer matched to the wrong bill can leave one out and count another twice; `web/src/lib/budget/lines.ts`), the set-aside as saving, the student's typed numbers over the bank's, and what is left over or short (`remainingCents`, `shortfallCents`, `fixedOverIncome`). PUT saves `{ amountCents }` for `income` or one category; DELETE removes that typed number so the line follows the bank's again (the undo on a typed line); both answer the budget. Saving goes through `PUT /safe-to-spend/answers`. 404 `not_linked` without a bank. |
| `POST /api/v1/penny` | One typed question to Ask Penny. Personal details are removed, a crisis gets the 988 line, then the server counts it with `claim_penny_ask` (service role, the session's student) and the model answers from the checked answers in `web/src/lib/penny/answers.ts`. 429 `penny_limit` at the limit, 503 `penny_unavailable` without a model key or `SUPABASE_SERVICE_ROLE_KEY`, or when the model fails. Tapped questions never call it. |
| `POST /api/v1/reminders/{id}/acted` | Mark a sent reminder acted on ("I paid it down", or "I paid it" on a follow-up). The first time is kept. |
| `POST /api/v1/reminders/{id}/snooze` | Body `{ choice }`: `tomorrow`, `in_2_days` or `day_before_due`, each 9:00 on the student's calendar, worked out by the server, through `snooze_reminder`. A choice past the reminder's due date, or already gone, is `409 past_due`; a dismissed or paid one is `409 closed`. |
| `POST /api/v1/reminders/{id}/dismiss` | Hide a sent reminder for the rest of its billing cycle, through `dismiss_reminder`. The first time is kept. |
| `POST /api/v1/reminders/read` | "Mark all read", through `mark_reminders_read`. Answers `{ marked }`. |
| `GET /api/v1/me/reminder-settings`, `PATCH /api/v1/me/reminder-settings` | Read and change `emailsOn` and the three per-kind toggles. |
| `PUT /api/v1/me/goal`, `DELETE /api/v1/me/goal` | The student's one goal. PUT takes `{ preset, name, amountCents, targetDate? }`, replaces any goal they had and answers `{ goal }` with its fixed `targetDate` and `monthlyCents`. `targetDate` is optional (left out or null: 6 months from the save), from today to 30 years out (400 otherwise); saving the same amount and date again keeps the monthly amount. DELETE answers 204 whether or not there was one. The screens read the goal on the server; there is no GET. |

## Server-only reminder routes

Not part of the student API, so not in `api/openapi.yaml`: no client calls them.

| Route | Who calls it | What it does |
| --- | --- | --- |
| `GET /api/v1/cron/reminders` | Vercel Cron, daily at 13:00 UTC (`web/vercel.json`), with `Authorization: Bearer <CRON_SECRET>`; anything else gets `401` | `purge_old_plaid_transactions()` first, then `purge_old_quota_rows()` (both best effort; a failure is logged with its code and never fails the job or the heartbeat), then `raise_reminder_follow_ups()` (never stops the emails; a failed call makes the heartbeat say fail, a skipped reminder does not), then `refresh_all_reminders(p_after)` in batches until it answers null (no new call 5 seconds after the first; a refresh that does not finish makes the heartbeat say fail, and the answer's `refreshed` false), then `claim_due_reminders(50)`, sends each through Resend, then `mark_reminder_sent(id)` or, on failure, `release_reminder_claim(id)`. Answers and logs counts only. |
| `GET`, `POST /api/v1/reminders/unsubscribe?token=` | The unsubscribe link and the `List-Unsubscribe` header in every reminder email | GET shows a confirm button and changes nothing (mail scanners open links). POST, the button or the inbox's one-click unsubscribe, calls `unsubscribe_reminders(student_id)`. The token is the student id and an HMAC-SHA256 of it keyed with `REMINDER_UNSUBSCRIBE_SECRET`; it never holds the email. |

The functions, all service role only (`supabase/migrations/20261024220000_reminder_sender.sql`, changed by `20261025200000_reminder_fixes.sql`):

| Function | Rule |
| --- | --- |
| `claim_due_reminders(p_limit)` | Reminders whose day has come on the student's calendar, unsent, at most one per student a day (none for a student who had one sent today or has one being sent), never to an unsubscribed student or for a kind turned off, only while the card still fits, never about a closing or due date already passed, never a due-date email (`payment_due`) while the card's autopay is `on`, the first-statement email (`check_autopay`) only for a new card (`source` `application`) and at most 3 days after its first close, at most one attempt a day and 3 in all. When two are due, the one whose date runs out first goes. Sets `claimed_at`, `attempted_at` and `attempts` and returns the email, card, credit limit, autopay status, due day and time zone. One claimer at a time. |
| `refresh_all_reminders(p_after, p_budget)` | (`20261117100000_security_db_limits.sql`) Re-plans every approved or rejected card with `refresh_reminders`, one student at a time in id order after `p_after`, skipping a card that fails with a warning. Stops after about `p_budget` (3 seconds) and answers the last student done, so the job carries on from there in a new statement; null when everyone is done. `reminder_refresh_state` (one row, no student access) keeps where a pass starts and the last student done, so a run after one that stopped early starts right after that student and wraps around, and nobody is skipped day after day. |
| `mark_reminder_sent(id)` | Sets `sent_at` once. |
| `release_reminder_claim(id)` | After a failed send: claimable again on the student's next day, attempts kept. True when that was the last attempt (the job reports it as abandoned). |
| `unsubscribe_reminders(student_id)` | Sets `reminders_unsubscribed_at` once. True only when this call turned emails off, so a second click is not counted again. |
| `raise_reminder_follow_ups()` | (`20261108210000_in_app_reminders.sql`) Sets `follow_up_at` once on a sent `statement_closing` reminder 2 days after its close on the student's calendar, when it is not marked paid, not dismissed and not snoozed past now, the card is approved, the student is subscribed with statement reminders on, and the payment due after that close has not passed. No email. Each reminder on its own: one that fails is skipped with a warning. Answers `raised` and `skipped`. |

The API route owner will implement a route only when its underlying dataset or
table is available. No route will claim a successful recommendation based on an
empty catalog or on client-authored ranking.

## Account deletion and deferred Plaid cleanup

`20261109160000_plaid_account_cleanup.sql` is applied by hand in the SQL editor: production has it, and cense-preview got it on 2026-11-18, when a check that day found it missing there. It follows the bank-link schema and is independent of #94's transaction-storage migration; it neither modifies nor purges transactions. The route checks `plaid_account_cleanup_ready()` before deleting analytics or auth, and returns 503 on an unmigrated database rather than losing a token.

The queue is not only for deleted accounts: Disconnect also queues an Item Plaid did not confirm removed (`disconnect_bank_link`, `20261118200000_disconnect_never_blocked.sql`, at most 3 rows per student), and everything below applies to those rows too. The existing authenticated daily reminders cron also runs `runAccountCleanup` concurrently, even if email settings are missing. It decrypts tokens only on the server and calls Plaid `/item/remove`. The response includes `plaidCleanup` counts only. Cleanup reuses the service client after the cron’s service-role check and keeps claiming five-row batches until no due work remains or 30 seconds from request start have elapsed. Each batch uses at most five parallel 10-second Plaid requests. A separate optional `PLAID_CLEANUP_HEARTBEAT_URL` check reports failures, unreadable tokens, unavailable cleanup, or a drain deferred by the budget, until a row has had 5 unreadable failures in a row and is given up (`gaveUp`, logged once, failing the check for that run only; Plaid errors are never given up); it never changes the reminder-delivery heartbeat. Encrypted rows remain for retry. Preserve `PLAID_TOKEN_KEY` until all tokens sealed under it have been cleaned up. A crashed worker's lease expires after 15 minutes; claim IDs prevent a stale worker acknowledging a newer attempt.

Local transaction/privilege checks: `psql <local-db-url> -v ON_ERROR_STOP=1 -f supabase/checks/plaid_account_cleanup.sql`. CI runs these on its disposable Supabase stack. The hosted migration is applied by hand, as above.

Rollback: first run `supabase/rollbacks/20261118200000_disconnect_never_blocked.down.sql` (Disconnect then falls back to removing at Plaid first and stops queueing), and revert the app to synchronous unlink, before using `supabase/rollbacks/20261109160000_plaid_account_cleanup.down.sql`. The transaction locks account deletion, refuses a nonempty cleanup queue, and leaves the schema intact on refusal. `supabase/checks/plaid_account_cleanup_rollback.py` exercises refusal with a queued token, successful empty rollback, and reapplication on a disposable local database.

### Verified bank update notices

`POST /bank-link/webhook` uses Plaid's signature rather than a student session. The handler verifies ES256, key expiry, the five-minute JWT age, the exact raw-body SHA-256 digest, and matching sandbox/production environment before calling `apply_plaid_bank_notice(text,text)` as service_role. That security-definer function alone resolves a verified Item ID to its owner and writes link status / bank_update_at. No body-supplied student ID is used. Anonymous and student callers cannot execute it. The student's `clear_bank_update_notice(timestamptz)` RPC clears only their own matching timestamp while their link is active; direct timestamp updates are not granted. SafeToSpend exposes the optional nullable `bankUpdateAt` for the refresh notice. New Link tokens include `studentId`, used to refuse an OAuth return under a different signed-in account.

### Initial bank findings

Home, GET `/safe-to-spend` and POST `/bank-link/findings` share `loadBankFindings` over the signed-in student's stored transactions. The `initialize_safe_to_spend_answers(jsonb,bigint,timestamptz)` RPC uses the caller's session and RLS, locks their bank link, checks its original `linked_at` and unanswered state, then calls the manual save function. Manual saves hold the same row lock. A losing initializer re-reads current answers; it does not overwrite them. No service role is used. Continuous groceries and gas-only car spending use `due_day = null` and reserve one monthly amount, rather than a fake 31st payment date. Manual dated car payments remain dated.
