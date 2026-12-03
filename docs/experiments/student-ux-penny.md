# Penny: illustrated checked answers and a thinking animation

Parent branch: culubo/penny-animation-library
Server flag: `CENSE_PENNY_LEARNING_UI`, default off.

Adds a short reaching-for-a-star Penny motion beside the real pending response indicator. Existing typing dots, error handling and source links remain; no artificial response delay is added.

Eight checked answers get explanatory step visuals: student budget, fixed/variable expenses, needs/wants, utilization, secured cards, avoiding interest, emergency funds and automatic saving. Utilization also has a labeled example bar ($200/$1,000=20%). Native details opens the explanation; Replay animates the steps. Reduced motion stops the CSS animation and uses Penny's existing still fallback.

The original checked answer and its source link remain visible. Examples are explicitly illustrative, not the user's balance or a score promise. No visual is invented for unrecognized/model-generated text, errors or crisis replies. Other checked answers remain text with sources; this is a first visual lesson set, not a full animated curriculum. No new model calls, tracking or personal-data collection.

Validation: 85 single-worker focused tests, targeted ESLint and TypeScript checks passed. No local full build, Docker or database was started.

## Review, rollout and undo

This change is draft and default off. Set the named server flag to the exact value `true` only on an approved preview, then redeploy that preview to test it. Unset/false preserves existing behavior. No production setting, migration, automatic data cleanup, merge or Slack message is part of this work.

To hide the UI, unset its flag and redeploy. To remove code, revert this isolated commit in a separate PR. Code rollback does not undo user actions saved through the existing APIs; normal Edit/Remove controls remain the recovery path.

Full hosted CI, mobile/accessibility review and a combined sandbox walkthrough are pending. Separate stacks depend on open parent PRs. Integrating the money and #160 WelcomeFlow changes must retain both optional props (quizFirst and animatedPenny) and their default-false behavior. The money result invitation and quiz reward-explanation prop also touch the same results page and must both be retained. Do not blindly replace either file during conflict resolution.
