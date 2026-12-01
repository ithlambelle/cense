# Bank findings integration and sandbox validation

Stacked on #137 at af37c1a. Fixes the two review blockers and wires Home / GET safe-to-spend to the same server reader as POST bank-link/findings. No extra Plaid call is made on page reads. Inference initializes unanswered setup only; existing answers and corrections remain authoritative. Subsequent automatic monthly re-inference is outside this change.

Continuous groceries and gas-only car reserves now have no due date. The existing number keeps them back once, #143's rolling calculation also keeps them once, and Coming up does not invent a payment date. Manual rent/phone and car payments keep their dates. Optional groceries/car due-day inputs preserve bank-inferred continuous values when other answers are edited.

## Validation performed

- 2,009 unit tests passed on this branch, including the new initialization-race and relink-generation route regressions.
- Changed-source ESLint, generated OpenAPI types, OpenAPI lint, Next typegen/TypeScript and the production build passed. OpenAPI lint reports the existing 10 warnings. The initial build could not resolve symlinked dependencies; it passed after copying dependencies inside the isolated workspace.
- A disposable PostgreSQL 18 instance applied the original bank-link migration and the new migration. Two simultaneous SQL sessions confirmed that inference blocks on the manual-answer row lock, returns false, and preserves rent and set-aside. Stale link generation and anonymous execution were rejected; continuous reserves were accepted.
- A separate #143 snapshot used this inference function: 36 rolling-compute/integration assertions passed, including 20,000-cent groceries and 5,000-cent gas reserves on January 31, February 1 and March 1, with no dated Coming up rows.
- Full Supabase / pgTAP / browser journeys have NOT run: Docker Desktop started, but its metadata store returned input/output errors while pulling Supabase images. No Docker reset or data deletion was attempted. PostgreSQL checks do not substitute for the full Supabase stack.

## Hosted sandbox gate (still pending)

1. Use a preview deployment backed by **cense-preview**, with `PLAID_ENV=sandbox`; do not change production.
2. Apply #137's `my_recent_transactions` and `profiles.budget_checked_at` migrations, then `20261129100000_bank_findings_initialization.sql`. Verify the RPC grants and `bill_coverage` constraint. Apply twice to verify idempotency.
3. In Plaid Sandbox, link a test bank with sufficient history. Confirm reading, Home and Your money show the same bills/reserves, and Coming up shows only dated payments.
4. Save a manual rent change while findings load in another tab; verify the manual amount survives. Repeat with disconnect/relink during inference.
5. Test empty/thin bank history, failed transaction reads, missing bank, broken link, continuous gas/groceries and a genuine car payment on the 31st. #143 must also be exercised in the integration preview before merging both.
6. Revert application code before applying the rollback. The rollback translates continuous values back to the legacy representation; it is unsuitable alongside #143's rolling calculation without the old app.

No migrations applied to a hosted database, no merge, deployment or Slack message performed by this change.
