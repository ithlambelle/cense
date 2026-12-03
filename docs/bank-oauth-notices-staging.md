# Bank OAuth and signed update notices — staging guide

Stacked on #144 (`us14/pilot-switch-v2`, 61d2d38), preserving its production allowlist and lifetime Item budget. This does not enable production or add pilot students.

## Behavior

- Optional `PLAID_REDIRECT_URI` and `PLAID_WEBHOOK_URL` must be fixed same-origin paths under `APP_BASE_URL`. Production requires HTTPS. The redirect has no query, fragment or credentials in configuration. Misconfiguration fails closed.
- Register the exact `/safe-to-spend/oauth` address in Plaid's dashboard. Link creation sends that redirect and the webhook URL. A bank linked before this feature receives its webhook configuration on the next refresh through `/item/webhook/update` (best effort, alongside the balance read).
- Same-tab OAuth return resumes the original, unexpired Link token with the received URL, preserving create/update mode and the signed-in student's identity. A missing, expired or different-owner session is refused. On completion the Link session is cleared and OAuth query parameters removed. Update mode refreshes the same Item rather than exchanging a new token. No arbitrary return destination is accepted.
- The browser stores only a short-lived Link token in sessionStorage; never a bank access token or a successful public token. A tab/browser that loses sessionStorage must restart from Accounts. Cross-tab/app-to-app behavior needs explicit Sandbox testing; it is not claimed verified.
- `/api/v1/bank-link/webhook` verifies Plaid's ES256 signature through `jose`, a maximum age of five minutes, key identity/expiry, and the SHA-256 of the exact raw body using a constant-time comparison. It rejects a different Plaid environment and bodies over 32 KiB. The handler needs no student cookie and does not refresh a session.
- Only the verified Item ID reaches the service-role RPC. It resolves the owner from the private Items table, then sets a notice timestamp and, when required, reconnect/relink status. Students cannot forge notices or update the timestamp directly. Unsupported verified events and unknown Items receive a generic acknowledgement.
- Ready transactions show a refresh notice on Home and Today. A successful balance + transaction refresh clears only the timestamp seen before it began, so a newer webhook is retained. Failed transaction sync leaves the notice. Reconnect/relink notices use the existing Accounts flow; a relink cannot be downgraded by an older reconnect event. Broken bank notices take precedence over the unfinished-setup prompt.

## Validation and limits

An initial full suite passed 2,047 tests. After the extra route/component and refresh cases, 30 focused OAuth/signature/route/refresh tests passed with one worker; another 26 client/refresh checks passed after existing-Item webhook registration was added. Changed-source ESLint passed, and the production build/typecheck passed before the final small notice/registration additions. Those additions need final remote CI. Twelve pgTAP assertions accompany the notice migration; they have not run locally because the Docker-based Supabase stack failed with a metadata-store I/O error.

No heavy local checks were restarted after the user's memory-pressure report. Use hosted CI for the full final suite and build. Do not equate a preview build with an applied migration or a Sandbox bank walkthrough.

## Hosted sandbox gate (pending)

1. Confirm the preview uses cense-preview, `PLAID_ENV=sandbox`, and the preview project's own service-role key. Do not copy production secrets into a preview.
2. Apply #144's pilot migration if needed and `20261129110000_plaid_bank_notices.sql` before this app version. Run the pgTAP file and verify both function grants and read-only access to the timestamp.
3. Set `APP_BASE_URL` to the stable preview origin. Set and register `PLAID_REDIRECT_URI=<origin>/safe-to-spend/oauth` and set `PLAID_WEBHOOK_URL=<origin>/api/v1/bank-link/webhook`. The exact OAuth URI must be allowlisted by Plaid; random per-commit origins cannot share one mismatched redirect.
4. Link First Platypus Bank - OAuth in Sandbox. Exercise desktop return, mobile/app-to-app return, cancellation, expired Link/session, changed signed-in account, and update mode. Confirm update mode consumes no new pilot slot.
5. Refresh an older Sandbox Item to register its webhook, then fire Sandbox transaction-ready, pending-disconnect and permission-revoked events. Check Home, Today and Accounts. Check a failed sync retains the notice, and a new event during refresh is not lost.
6. Combine with the shared findings branch for the complete detected-bill walkthrough; these are separate stacks on #137 and #144. Neither branch by itself is a complete combined staging environment.

The connected Vercel account currently exposes only culubo's team, not ithlambelle's Cense team. The school/Work Chrome profile was unavailable at the last inventory. No hosted migration, production change, merge or Slack post has been performed.

References: https://plaid.com/docs/link/oauth/ ; https://plaid.com/docs/api/webhooks/webhook-verification/ ; https://plaid.com/docs/link/update-mode/
