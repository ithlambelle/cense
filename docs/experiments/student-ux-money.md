# Student money: optional quiz-first setup and clearer expense questions

Parent branch: culubo/bank-findings-integration
Server flag: `CENSE_STUDENT_MONEY_UI`, default off.

Housing: dorm/rent and no-separate-cost wording; prevent housing counted again in tuition. Tuition: explains grants/scholarships/federal/private loans versus current out-of-pocket payments and future debt repayment. Transport: own car or public transit, with no-cost choice. The existing `car` slot stores the monthly transport amount; no new transport/loan-account model is introduced. The backend continues to store current payer and amounts, not a detailed funding source.

Groceries: removes the due-day field and saves null. Transport can use an optional fixed-payment day, otherwise remains monthly ongoing spending. Existing computation and API schema are unchanged.

Savings: daily/yearly/monthly/weekly-paycheck/every-two-weeks/twice-monthly choices convert to a rounded monthly reserve with the existing cap. Only the monthly equivalent is saved; reopening shows that monthly amount, as the UI explains. No transfers or payday scheduling.

Quiz-first entry: Welcome proceeds through Start to an unfinished card quiz; a completed quiz goes to results. Money setup is an optional result invitation and has a skip link. Existing data is not cleared. Students with tracked cards still go Home. Requires the existing bank feature for an actual money plan.

Income source: the new setup note explains that bank balances/reviewed transactions are inputs, not guaranteed future pay. Monthly income remains editable in Your money / This month; no duplicate exact-income field is collected in bill setup.

Calculation details: native details/summary controls explain the live Today formula and the This month method, available to touch and keyboard users. Transport is labeled as such in the opt-in Today view.

Validation: 67 single-worker focused tests, targeted ESLint and TypeScript checks passed. No local full build, Docker or database was started.

## Review, rollout and undo

This change is draft and default off. Set the named server flag to the exact value `true` only on an approved preview, then redeploy that preview to test it. Unset/false preserves existing behavior. No production setting, migration, automatic data cleanup, merge or Slack message is part of this work.

To hide the UI, unset its flag and redeploy. To remove code, revert this isolated commit in a separate PR. Code rollback does not undo user actions saved through the existing APIs; normal Edit/Remove controls remain the recovery path.

Full hosted CI, mobile/accessibility review and a combined sandbox walkthrough are pending. Separate stacks depend on open parent PRs. Integrating the money and #160 WelcomeFlow changes must retain both optional props (quizFirst and animatedPenny) and their default-false behavior. The money result invitation and quiz reward-explanation prop also touch the same results page and must both be retained. Do not blindly replace either file during conflict resolution.
