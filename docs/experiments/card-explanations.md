# Card explanation preview

Parent: #155 (`culubo/student-card-options`). Flag: `CENSE_CARD_EXPLANATIONS`, default off.

An optional display overlay names matching criteria without estimating approval odds, and separates ongoing annual rewards from first-year promotions. The estimate reuses existing spending assumptions, caps and conditional-rate exclusions; it removes introductory rate boosts and bonuses. Unknown point values or missing spending stay unknown. Estimates are before annual fees and interest; existing annual fee/deposit chips remain visible.

No issuer terms or catalog entries change. Ranking, saved recommendation versions, issuer links and tracking are unchanged. No external product claims were added. The source branch's existing student-card ranking work remains separately reviewable in #155.

Validation: 46 focused tests passed, including catalog immutability, unknowns, excluded conditional rates, default absence and unchanged card order. Full build and integration checks remain CI responsibilities.

## Rollout and undo

This is an isolated draft experiment. No database migration, API changes, new analytics, ranking changes, or automatic data writes. Review the diff against the named parent PR before merging. Do not merge or deploy as part of this work.

Leave the server environment flag unset to preserve existing behavior. Enable the exact value `true` only on an approved sandbox preview; redeploy that preview for the environment change to take effect. Check mobile layout, accessibility, existing navigation, and the unchanged save/apply actions before considering wider rollout.

To hide the experiment, unset the flag (or set `false`) and redeploy. To remove the code, revert the experiment commit in a new PR. Reverting a Git commit does not reverse user actions performed through existing app controls.
