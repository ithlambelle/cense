# Student card matching, rules v1.5 (proposed)

The catalog already contains 53 cards, including Savor and Quicksilver for Students, Chase Freedom Rise, Discover student cards and Bank of America student cards. Adding more rows alone does not make these useful alternatives: v1.4 prefers the lowest history requirement before considering rewards. That keeps Discover ahead of Capital One student cards even when the student meets both requirements.

## Ranking

Keep every existing eligibility gate, caution, reason, evidence requirement and recent-denial rule. After comparing fit, number of cautions, recent-denial rebuilding preference, published history evidence and student focus, compare:

1. A stated upgrade path when the goal is building credit.
2. No annual fee.
3. Unsecured status.
4. After a recent denial, lower history requirement.
5. Estimated year-one value, only with a spending answer.
6. Lower history requirement as a fallback.
7. Stable card ID.

This moves only the history fallback, previously before goal, fees, security and value. It does not change card eligibility or imply a quantified approval probability. Saved recommendations retain their old version; new results use `fit-rules v1.5` through the existing save contract. No migration is needed.

## Three useful alternatives

Keep the first ranked card. Within each fit/caution-count/published-evidence/secured/annual-fee class, consider other brands before a second card from one brand. Preserve class order from the ranking. The existing maximum of two cards per brand remains; repeat a brand within the same class before moving to another class. A stretch, annual fee or deposit is never introduced merely to fill a brand quota ahead of a same-class alternative. Discover and Capital One remain separate consumer brands, as in the existing catalog, rather than a claim that they are unrelated issuing banks.

Examples tested against the existing catalog, for a student with limited history and $200–$500 monthly spending:

| Spending | First match |
| --- | --- |
| Dining or groceries | Capital One Savor for Students |
| Gas and rides | Discover it Student Chrome |
| Travel home | Capital One Quicksilver for Students |

Each of these profiles gets three brands of likely-fit, no-annual-fee, unsecured options. A student with no history still sees the existing eligibility distinction: Capital One's limited-history cards do not become likely fits. Skipping spending does not invent rewards estimates. First-year values include existing bonus assumptions and are not ongoing annual returns.

## Sources and limits

Issuer pages checked on November 29, 2026:

- [Capital One student comparison](https://www.capitalone.com/credit-cards/students/)
- [Savor for Students](https://www.capitalone.com/credit-cards/savor-student/)
- [Discover student cards](https://www.discover.com/credit-cards/student-credit-card/)
- [Chase Freedom Rise](https://creditcards.chase.com/cash-back-credit-cards/freedom/rise)

This change uses existing catalog facts and reward estimates; it adds no product terms or new eligibility claims. Bank of America cards retain estimated evidence and the conservative history requirement. International-student eligibility, SSN/ITIN acceptance, foreign-transaction fees, ongoing rewards versus first-year bonuses and credit-union membership would need sourced data and explicit preferences before they can drive ranking. Issuer preapproval remains the next check; a fit is not approval.

Stacked on #151 to preserve its v1.4 denial fix and disclosures. Retarget after #149 and #151 merge; update the team's shared rules page when this policy is accepted. This branch does not change a live deployment.
