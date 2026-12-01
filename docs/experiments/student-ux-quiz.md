# Student quiz: preserve results, clarify income and simplify bank browsing

Parent branch: culubo/student-card-options
Server flag: `CENSE_STUDENT_QUIZ_UI`, default off.

Exact annual-income entry is optional alongside the existing bands. Strict dollar parsing maps to the existing bands at $5,000/$15,000 boundaries. Only the band is submitted, never the exact amount; the existing age-specific income guidance remains visible. No slider is required because the requested alternative is exact input.

Tax help links to https://www.irs.gov/individuals/check-if-you-need-to-file-a-tax-return and explains that filing depends on tax year, income type and dependency. Source checked November 30, 2026. There is no universal student threshold and the app does not make an individual tax determination.

Never-applied choice maps to recentDenial=false. The backend saves whether a recent denial occurred, not a separate application-history category. Existing credit-history question is unchanged. A reload can therefore select the equivalent No answer.

Deposit clarification explicitly says no money is paid to Cense; any future deposit goes to the issuer. Choosing an answer does not apply or pay anything.

A completed quiz opens a saved-matches entry, not an apparent reset. Review/change is explicit. Incomplete first-pass answers already save after each choice and resume at the first missing answer. Retakes keep the previous completed result until finishing; partial retake edits are not separately persisted. Existing tests cover both.

Bank browsing: compact native details/summary groups, catalog-derived no-fee/secured counts, and a personalized highlight per bank from the existing ranking after owned-card exclusions. No fit means no highlight. Counts and fees do not imply a bank-wide benefit guarantee. All original cards remain accessible. Add a card I already have leads to the existing #149 picker/free-name entry; it is not reimplemented.

Result calculations: expandable first-year rewards assumptions and components; no recommendation/ranking changes beyond parent #155, no invented spending and no new recommendation record fields.

Validation: 82 single-worker focused tests, targeted ESLint and TypeScript checks passed. No local full build, Docker or database was started.

## Review, rollout and undo

This change is draft and default off. Set the named server flag to the exact value `true` only on an approved preview, then redeploy that preview to test it. Unset/false preserves existing behavior. No production setting, migration, automatic data cleanup, merge or Slack message is part of this work.

To hide the UI, unset its flag and redeploy. To remove code, revert this isolated commit in a separate PR. Code rollback does not undo user actions saved through the existing APIs; normal Edit/Remove controls remain the recovery path.

Full hosted CI, mobile/accessibility review and a combined sandbox walkthrough are pending. Separate stacks depend on open parent PRs. Integrating the money and #160 WelcomeFlow changes must retain both optional props (quizFirst and animatedPenny) and their default-false behavior. The money result invitation and quiz reward-explanation prop also touch the same results page and must both be retained. Do not blindly replace either file during conflict resolution.
