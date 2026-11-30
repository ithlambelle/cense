# Goal impact preview

Parent: #147 (`feat/goals-and-plan`). Flag: `CENSE_GOAL_IMPACT_PREVIEW`, default off.

Read-only before/after daily room, based on the same bank snapshot, card balance and already-counted 30-day bill reserves as safe to spend. Replaces the existing set-aside in the projection rather than subtracting it twice. No forecast income, transfers or actual savings progress is inferred. Bank-read date is shown; it is not a claim of fresh data. Missing or invalid snapshots hide the preview. Pay-off-card flow is unchanged.

Accept/Edit use the existing controls and existing API payload. An accepted plan remains accepted after disabling this feature; use existing Edit controls to change the set-aside. No new user data needs deletion.

Validation: 24 focused unit/component tests passed, including calculation agreement, invalid snapshots, no input mutation, default absence, and unchanged accept payload. Full build and integration checks remain CI responsibilities.

## Rollout and undo

This is an isolated draft experiment. No database migration, API changes, new analytics, ranking changes, or automatic data writes. Review the diff against the named parent PR before merging. Do not merge or deploy as part of this work.

Leave the server environment flag unset to preserve existing behavior. Enable the exact value `true` only on an approved sandbox preview; redeploy that preview for the environment change to take effect. Check mobile layout, accessibility, existing navigation, and the unchanged save/apply actions before considering wider rollout.

To hide the experiment, unset the flag (or set `false`) and redeploy. To remove the code, revert the experiment commit in a new PR. Reverting a Git commit does not reverse user actions performed through existing app controls.
