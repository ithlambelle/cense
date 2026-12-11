// Created with Claude Code (2026-12-09). The interest rate each card in the
// catalog charges on purchases (its purchase APR), for the card page's "Fees
// and rates". Students asked what interest a card charges and the page did not
// say (Ben, Dec 9: add it, for all cards). Kept apart from cards.json like
// rewards.ts and deposit.ts: a display fact that never changes a card's tier
// or order, so it is not part of the API's card or of card_data_version.
//
// Every rate is the issuer's own figure, read on sourceUrl on verifiedAt.
// Rates are whole basis points, never fractions: 2924 is 29.24%. Change a
// value only after re-reading the issuer's page, and set that card's
// verifiedAt, not READ. Where no rate could be read, there is no number here:
// never fill one in from a comparison site or from memory.
//
// - Every rate here is variable: it moves when the Prime Rate moves, so
//   verifiedAt matters as much as the number, and the page shows it.
// - Capital One, Discover and Wells Fargo state a few set rates, not a range
//   ("18.74%, 24.74% or 28.74%"). minBps and maxBps are the ends.
// - Bank of America and U.S. Bank count an intro rate in billing cycles. They
//   are stored as months.
// - U.S. Bank's pages fill their rates in by script, so each was read from the
//   rate file on usbank.com that the card's own page loads.
// - The weekly card data check (docs/card-data.md) does not read these yet.

// The 0% (or other) rate on purchases a new account starts with.
export type IntroApr = {
  bps: number;
  // how long it lasts, in months
  months: number;
  // the issuer says "up to" this long: some applicants get a shorter offer
  upTo?: boolean;
};

export type PurchaseApr = (
  | {
      // read on the issuer's page
      status: "verified";
      // the lowest and highest rate the issuer states; equal for one rate
      minBps: number;
      maxBps: number;
      variable: boolean;
      intro: IntroApr | null;
    }
  // the issuer says the card charges no interest at all. Not a 0% rate: the
  // page says "No interest", never "0% APR", which reads as a promotion.
  | { status: "no_interest" }
  // not_verified: the issuer's page was opened and showed no rate.
  // not_offered: the issuer no longer has a page for the card.
  // Neither carries a number, and the card page points to the issuer instead.
  | { status: "not_verified" | "not_offered" }
) & {
  // the page that was read (or, with no rate, the page that was tried)
  sourceUrl: string;
  // the day it was read
  verifiedAt: string;
};

// All 53 cards were read on READ.
const READ = "2026-12-09";

// In catalog order. Notes on single cards:
// - chime-card: its agreement says "there is no interest rate or minimum
//   payment"; the balance is paid in full from money already moved in.
// - chase-slate-edge: Chase's page for it now redirects to its home page (the
//   catalog has it closed to new applicants), so no rate is recorded.
// - The five Citi cards: Citi's card and terms pages leave the rate blank
//   ("the variable APR will be % - %"), in a browser too.
// - amex-blue-cash-everyday: the intro is "up to 18 months"; the page says it
//   can be shorter and that some applicants get none.
// - us-bank-shield: its 21 billing cycles are "for a limited time".
export const PURCHASE_APR: Readonly<Record<string, PurchaseApr>> = {
  "capital-one-savor-students": { status: "verified", minBps: 1874, maxBps: 2874, variable: true, intro: null, sourceUrl: "https://www.capitalone.com/credit-cards/savor-student/", verifiedAt: READ },
  "capital-one-quicksilver-students": { status: "verified", minBps: 1874, maxBps: 2874, variable: true, intro: null, sourceUrl: "https://www.capitalone.com/credit-cards/quicksilver-student/", verifiedAt: READ },
  "capital-one-platinum": { status: "verified", minBps: 2924, maxBps: 2924, variable: true, intro: null, sourceUrl: "https://www.capitalone.com/credit-cards/platinum/", verifiedAt: READ },
  "capital-one-platinum-secured": { status: "verified", minBps: 2924, maxBps: 2924, variable: true, intro: null, sourceUrl: "https://www.capitalone.com/credit-cards/platinum-secured/", verifiedAt: READ },
  "capital-one-ventureone": { status: "verified", minBps: 1874, maxBps: 2874, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.capitalone.com/credit-cards/ventureone/", verifiedAt: READ },
  "capital-one-quicksilver": { status: "verified", minBps: 1874, maxBps: 2874, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.capitalone.com/credit-cards/quicksilver/", verifiedAt: READ },
  "capital-one-savor": { status: "verified", minBps: 1874, maxBps: 2874, variable: true, intro: { bps: 0, months: 12 }, sourceUrl: "https://www.capitalone.com/credit-cards/savor/", verifiedAt: READ },
  "capital-one-quicksilver-secured": { status: "verified", minBps: 2924, maxBps: 2924, variable: true, intro: null, sourceUrl: "https://www.capitalone.com/credit-cards/quicksilver-secured/", verifiedAt: READ },
  "capital-one-quicksilver-good-credit": { status: "verified", minBps: 2924, maxBps: 2924, variable: true, intro: null, sourceUrl: "https://www.capitalone.com/credit-cards/quicksilver-good-credit/", verifiedAt: READ },
  "capital-one-savor-good-credit": { status: "verified", minBps: 2924, maxBps: 2924, variable: true, intro: null, sourceUrl: "https://www.capitalone.com/credit-cards/savor-good-credit/", verifiedAt: READ },
  "capital-one-ventureone-good-credit": { status: "verified", minBps: 2924, maxBps: 2924, variable: true, intro: null, sourceUrl: "https://www.capitalone.com/credit-cards/ventureone-good-credit/", verifiedAt: READ },
  "discover-it-student-cash-back": { status: "verified", minBps: 1674, maxBps: 2574, variable: true, intro: { bps: 0, months: 6 }, sourceUrl: "https://www.discover.com/credit-cards/student-credit-card/it-card/", verifiedAt: READ },
  "discover-it-student-chrome": { status: "verified", minBps: 1674, maxBps: 2574, variable: true, intro: { bps: 0, months: 6 }, sourceUrl: "https://www.discover.com/credit-cards/student-credit-card/chrome-card/", verifiedAt: READ },
  "discover-it-secured-cash-back": { status: "verified", minBps: 2924, maxBps: 2924, variable: true, intro: null, sourceUrl: "https://disclosures.capitalone.com/disclosure.41586.en-US.html", verifiedAt: READ },
  "discover-it-cash-back": { status: "verified", minBps: 1874, maxBps: 2874, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.discover.com/credit-cards/cash-back/it-card/", verifiedAt: READ },
  "discover-it-chrome": { status: "verified", minBps: 1774, maxBps: 2674, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.discover.com/credit-cards/cash-back/chrome/", verifiedAt: READ },
  "discover-it-miles": { status: "verified", minBps: 1774, maxBps: 2674, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.discover.com/credit-cards/travel/", verifiedAt: READ },
  "chime-card": { status: "no_interest", sourceUrl: "https://www.chime.com/policies/bancorp/chime-card-agreement/", verifiedAt: READ },
  "chase-freedom-unlimited": { status: "verified", minBps: 1849, maxBps: 2799, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://sites.chase.com/services/creatives/pricingandterms.html/content/dam/pricingandterms/LGC61498.html", verifiedAt: READ },
  "chase-freedom-flex": { status: "verified", minBps: 1849, maxBps: 2799, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://sites.chase.com/services/creatives/pricingandterms.html/content/dam/pricingandterms/LGC60938.html", verifiedAt: READ },
  "chase-freedom-rise": { status: "verified", minBps: 1849, maxBps: 2799, variable: true, intro: null, sourceUrl: "https://sites.chase.com/services/creatives/pricingandterms.html/content/dam/pricingandterms/LGC65397.html", verifiedAt: READ },
  "chase-slate-edge": { status: "not_offered", sourceUrl: "https://creditcards.chase.com/credit-building-credit-cards/slate/edge", verifiedAt: READ },
  "citi-strata": { status: "not_verified", sourceUrl: "https://www.citi.com/credit-cards/citi-strata-credit-card", verifiedAt: READ },
  "citi-double-cash": { status: "not_verified", sourceUrl: "https://www.citi.com/credit-cards/citi-double-cash-credit-card", verifiedAt: READ },
  "citi-simplicity": { status: "not_verified", sourceUrl: "https://www.citi.com/credit-cards/citi-simplicity-credit-card", verifiedAt: READ },
  "citi-diamond-preferred": { status: "not_verified", sourceUrl: "https://www.citi.com/credit-cards/citi-diamond-preferred-credit-card", verifiedAt: READ },
  "citi-secured": { status: "not_verified", sourceUrl: "https://www.citi.com/credit-cards/citi-secured-credit-card", verifiedAt: READ },
  "chase-slate": { status: "verified", minBps: 1849, maxBps: 2849, variable: true, intro: { bps: 0, months: 21 }, sourceUrl: "https://sites.chase.com/services/creatives/pricingandterms.html/content/dam/pricingandterms/LGC65339.html", verifiedAt: READ },
  "bofa-customized-cash-students": { status: "verified", minBps: 1774, maxBps: 2774, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4079543&productoffercode=V7&locale=en_US", verifiedAt: READ },
  "bofa-unlimited-cash-students": { status: "verified", minBps: 1774, maxBps: 2774, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4082120&productoffercode=WV&locale=en_US", verifiedAt: READ },
  "bofa-travel-rewards-students": { status: "verified", minBps: 1774, maxBps: 2774, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4079335&productoffercode=A4&locale=en_US", verifiedAt: READ },
  "bofa-bankamericard-students": { status: "verified", minBps: 1524, maxBps: 2624, variable: true, intro: { bps: 0, months: 21 }, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4079408&productoffercode=42&locale=en_US", verifiedAt: READ },
  "bofa-customized-cash": { status: "verified", minBps: 1774, maxBps: 2774, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4079537&productoffercode=8H&locale=en_US", verifiedAt: READ },
  "bofa-unlimited-cash": { status: "verified", minBps: 1774, maxBps: 2774, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4082058&productoffercode=6E&locale=en_US", verifiedAt: READ },
  "bofa-travel-rewards": { status: "verified", minBps: 1774, maxBps: 2774, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4079333&productoffercode=75&locale=en_US", verifiedAt: READ },
  "bofa-bankamericard": { status: "verified", minBps: 1524, maxBps: 2624, variable: true, intro: { bps: 0, months: 21 }, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4079406&productoffercode=5Y&locale=en_US", verifiedAt: READ },
  "bofa-bankamericard-secured": { status: "verified", minBps: 2624, maxBps: 2624, variable: true, intro: null, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4079410&productoffercode=SP&locale=en_US", verifiedAt: READ },
  "bofa-customized-cash-secured": { status: "verified", minBps: 2774, maxBps: 2774, variable: true, intro: null, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4079151&productoffercode=6S&locale=en_US", verifiedAt: READ },
  "bofa-unlimited-cash-secured": { status: "verified", minBps: 2774, maxBps: 2774, variable: true, intro: null, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4081896&productoffercode=9J&locale=en_US", verifiedAt: READ },
  "bofa-travel-rewards-secured": { status: "verified", minBps: 2774, maxBps: 2774, variable: true, intro: null, sourceUrl: "https://www.bankofamerica.com/credit-cards/terms-and-conditions/?campaignid=4079337&productoffercode=5S&locale=en_US", verifiedAt: READ },
  "amex-blue-cash-everyday": { status: "verified", minBps: 1974, maxBps: 2874, variable: true, intro: { bps: 0, months: 18, upTo: true }, sourceUrl: "https://www.americanexpress.com/us/credit-cards/card/blue-cash-everyday/", verifiedAt: READ },
  "apple-card": { status: "verified", minBps: 1774, maxBps: 2799, variable: true, intro: null, sourceUrl: "https://www.apple.com/apple-card/", verifiedAt: READ },
  "wells-fargo-active-cash": { status: "verified", minBps: 1874, maxBps: 2874, variable: true, intro: { bps: 0, months: 12 }, sourceUrl: "https://www.wellsfargo.com/credit-cards/documents/active-cash-terms/", verifiedAt: READ },
  "wells-fargo-autograph": { status: "verified", minBps: 1874, maxBps: 2874, variable: true, intro: { bps: 0, months: 12 }, sourceUrl: "https://www.wellsfargo.com/credit-cards/documents/autograph-visa-terms/", verifiedAt: READ },
  "wells-fargo-reflect": { status: "verified", minBps: 1774, maxBps: 2849, variable: true, intro: { bps: 0, months: 21 }, sourceUrl: "https://www.wellsfargo.com/credit-cards/documents/reflect-visa-terms/", verifiedAt: READ },
  "us-bank-cash-plus": { status: "verified", minBps: 1799, maxBps: 2824, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.usbank.com/svt/usbank/rateapi.param-03_88256_8069_WRH8D23H2R.USB.json", verifiedAt: READ },
  "us-bank-altitude-go": { status: "verified", minBps: 1774, maxBps: 2774, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.usbank.com/svt/usbank/rateapi.param-03_88268_18569_HQWRM3D57Q.USB.json", verifiedAt: READ },
  "us-bank-altitude-connect": { status: "verified", minBps: 1774, maxBps: 2774, variable: true, intro: { bps: 0, months: 15 }, sourceUrl: "https://www.usbank.com/svt/usbank/rateapi.param-03_88416_18569_8BB5BD89H1.USB.json", verifiedAt: READ },
  "us-bank-smartly": { status: "verified", minBps: 1849, maxBps: 2849, variable: true, intro: { bps: 0, months: 12 }, sourceUrl: "https://www.usbank.com/svt/usbank/rateapi.param-03_87869_8069_36672BDX52.USB.json", verifiedAt: READ },
  "us-bank-shield": { status: "verified", minBps: 1724, maxBps: 2824, variable: true, intro: { bps: 0, months: 21 }, sourceUrl: "https://www.usbank.com/svt/usbank/rateapi.param-03_88592_8069_7HDBW6317B.USB.json", verifiedAt: READ },
  "us-bank-secured-visa": { status: "verified", minBps: 2774, maxBps: 2774, variable: true, intro: null, sourceUrl: "https://www.usbank.com/svt/usbank/rateapi.param-03_88237_8069_MD5RPQV6DH.USB.json", verifiedAt: READ },
  "us-bank-altitude-go-secured": { status: "verified", minBps: 2874, maxBps: 2874, variable: true, intro: null, sourceUrl: "https://www.usbank.com/svt/usbank/rateapi.param-03_88242_18569_B2MPW77HH7.USB.json", verifiedAt: READ },
  "us-bank-cash-plus-secured": { status: "verified", minBps: 2874, maxBps: 2874, variable: true, intro: null, sourceUrl: "https://www.usbank.com/svt/usbank/rateapi.param-03_88239_8069_27PPH4GHG8.USB.json", verifiedAt: READ },
};

// The card's purchase APR, or null for a card not in the catalog.
export function purchaseApr(cardId: string): PurchaseApr | null {
  return PURCHASE_APR[cardId] ?? null;
}
