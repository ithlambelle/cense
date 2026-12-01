# Combined student UX and SVG Penny preview

Branch: `culubo/penny-full-app-demo` (draft PR165). Full app:
https://cense-git-culubo-penny-full-app-demo-ithlambelles-projects.vercel.app/

## Why earlier changes were missing

The previous165 preview integrated164's SVG renderer and163's learning visuals, but did not include161's student money UI or162's quiz/catalog UI. Those were separate draft stacks, default off. Sending the earlier URL without that distinction was incomplete. This revision combines the quiz/catalog stack and the money UI delta while retaining the current bank backend; it does not blindly merge the unrelated findings backend from156.

All four experiments now activate together only on this exact Vercel preview branch. Original explicit flags retain their behavior; production is not promoted or configured by this work. Existing Cense and Vercel authentication remain.

## Feedback coverage

| Requested change | What this revision contains | Limit |
|---|---|---|
| Add an existing card with search | Accessible keyboard/mouse combobox; every matching catalog product, blank search shows all53; aliases such as Amex/BofA; scrollable list; custom-name entry on zero matches | The catalog is not every card worldwide. Visa/Mastercard are networks, so those queries show all products with an explanation rather than guessed network matches. A network alone cannot be saved as a card. |
| Dorm/no rent; tuition funding | Dorm and no-separate-cost choices; aid/loans/grants guidance distinguishes current payments from funding | The existing payer/amount model does not save a detailed funding-source or loan schedule. |
| Groceries without due day | No day field, corrected step/final validation and API, additive database constraint migration | The migration must be applied to the verified preview database before null-day saves work. No hosted database was changed. |
| No car/public transit | Transport wording, no-cost option, optional fixed-payment day; blank means ongoing costs | Uses the existing transport/car slot, not a separate vehicle/transit data model. Same database migration prerequisite. |
| Savings per day/year/paycheck | Daily, annual, monthly, weekly/every-two-weeks/twice-monthly paycheck amounts convert to a displayed monthly reserve | Saves the monthly equivalent; does not move money or schedule transfers. |
| Income source | Editable monthly income remains in Your money; explanation distinguishes bank history/balances from future pay | Plaid is not presented as proof of future income. |
| Quiz before optional budgeting | First-time quiz-first routing; optional money invitation after saved results; skip link | Existing tracked-card users retain Home. Bank setup still needs the existing sandbox bank feature. |
| Income numeric input; tax tip | Optional exact annual-dollar entry plus existing bands; IRS filing-help link | Only the band is saved. No universal student tax filing threshold is asserted. |
| Never applied | Explicit choice on the recent-denial question | Stores recentDenial=false, not a separate application-history field. |
| Refundable deposit | Clearly goes to the issuer, not Cense; answering is not applying/paying | No payment flow added. |
| Calculation explanations | Expandable first-year reward assumptions, Today formula, This month method | Covers these estimates, not every derived number throughout the product. Touch/keyboard work without hover. |
| Quiz doesn't reset | Finished results open saved-match entry; first-pass progress resumes at the missing question; explicit review/change | A partial retake is not separately persisted; previous finished result remains until completion. |
| Penny typing and sources | Existing real pending indicator plus thinking motion; real answer source links retained | No artificial typing delay. |
| Visual explanations | Eight checked lesson topics have explanatory steps and replay; reduced motion supported | Not every checked/model-generated response has an animation. |
| Bank grouping | Collapsed bank groups with catalog-based counts and personalized best-fit highlights, all cards reachable | No invented bank-wide benefit guarantee; no highlight when no fit. |
| SVGs everywhere | Shared happy/idle/sad/swim, avatars, welcome, Learn/chat, all seven poses and static/reduced-motion variants now use supplied SVG rigs | Pack SVGs embed high-resolution lossless artwork layers; they are not pure vector paths. Old files remain only for explicit WebP comparison/rollback. |

## Verification and deployment boundary

Focused card, quiz, result, money, routing, SVG and component checks run with one worker; TypeScript and ESLint checked. OpenAPI YAML and types regenerated. Vercel performs the full build remotely. Record final check counts and deployment status on the PR.

Database migrations are prepared, not applied: ongoing expenses (`20261130210000`) and imported existing-card removal (`20261126150000`). Existing-card creation/search does not depend on the removal migration. Do not claim removal or null-day budget saves were verified against hosted data. No production database writes, merges, promotions, auth changes or Slack messages.

Undo the app revision by reverting its single integration commit on this preview branch. Stop using this preview to return to the previous production app. The ongoing-expense down migration aborts if new null-day rows require review rather than inventing due dates. Existing user data is never silently cleared.
