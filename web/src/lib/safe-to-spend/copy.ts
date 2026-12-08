import type { Bill, CoveredBy } from "./compute";

// The words of the safe-to-spend screens, from Flow C (Figma 222:2041,
// 222:2090, 222:2133). Kept short: in-app copy is read on a phone.

export const BILL_COPY: Record<Bill, { label: string; question: string; amountLabel: string }> = {
  rent: { label: "Rent", question: "Who covers your rent?", amountLabel: "Your rent each month" },
  phone: { label: "Phone", question: "Who covers your phone?", amountLabel: "Your phone bill each month" },
  // Asked per semester (Ben, Oct 27); the sum uses its monthly figure.
  tuition: { label: "Tuition", question: "Who covers your tuition?", amountLabel: "Your tuition each semester" },
  groceries: { label: "Groceries", question: "Who covers your groceries?", amountLabel: "Your groceries each month" },
  car: { label: "Car", question: "Who covers your car?", amountLabel: "Your car costs each month" },
};

// "Split" asks for the student's own part, so no 50/50 is assumed.
export const SHARE_LABEL = "Your share each month";
export const SEMESTER_SHARE_LABEL = "Your share each semester";
// The day a monthly bill is due: safe to spend keeps back each date that falls
// in the next 30 days.
export const DUE_DAY_LABEL = "Due on day";

export const COVERED_BY_LABELS: Record<CoveredBy, string> = {
  me: "Me",
  family: "Family",
  split: "Split",
  none: "Not applicable",
};

export const SAFE_TO_SPEND_COPY = {
  preview: "Preview",
  // Shown only where PLAID_ENV is sandbox (test banks). With real banks for
  // the pilot, the note goes and the invitation says what it reads.
  sandboxNote: "Sandbox only, no live data",
  inviteTitle: "See what’s safe to spend",
  inviteBody: "A daily number from a sandbox bank. No real bank data.",
  inviteBodyLive: "A daily number from your bank. Read only.",
  // "Link your bank" (Flow 5 C1, 821:9643; the same screen as Flow 1 E1,
  // 821:8502). Reads up to 2 years at link and keeps it while linked (Ben,
  // Nov 22; #134 and #135). Merge this right after #135.
  connectTitle: "Link your bank",
  connectBody: "So Cense can find your next step and what’s safe to spend.",
  consent: [
    {
      title: "Read only",
      body: "We read balances and up to 2 years of transactions to find your bills and income. We can’t move money.",
    },
    { title: "Private", body: "We never see your bank login." },
    { title: "Yours to delete", body: "We keep it only while you’re linked. Disconnect anytime and we delete it all." },
  ],
  connectAction: "Link your bank",
  connectSkip: "Skip for now",
  securedBy: "Secured by Plaid.",
  // By the Link button (Ben, Dec 4): who takes the sign-in. Plaid Link takes
  // it, or for OAuth banks (Chase, Bank of America and most large banks) hands
  // it to the bank's own site; either way it never reaches Cense. The Private
  // row above already says we never see the login.
  connectTrust: "You sign in to your bank through Plaid or your bank, never Cense.",
  // Plaid's notice (its launch checklist asks apps to give one before Link).
  plaidPrivacy: "How Plaid handles your data",
  // Home, in production, for a student who cannot link a bank yet. One quiet
  // line, no button (Ben, Dec 4). linkSoon: outside the pilot. linkFull: in
  // the pilot with no room left (their own allowance or the team's budget),
  // so "opening to more students" would not be true for them.
  linkSoon: "Bank linking is opening to more students soon.",
  linkFull: "To link a bank, ask the Cense team for a new pilot spot.",
  // The footer's second sentence (821:9662), ending in the policy link.
  privacyAgree: "By continuing you agree to the",
  privacyPolicy: "Privacy Policy",
  familyNote: "Family support counts as income.",
  setAsideTitle: "Anything to keep aside each month?",
  // D4 (Flow D, 709:1427).
  setAsideBody: "Savings or a cushion. We leave this out of your Safe to spend.",
  setAsideLabel: "Set aside each month",
  // Under a $0 when no account is counted (Ben, Dec 4: one line).
  noneCounted: "No account counted.",
  noneCountedLink: "Choose in Profile.",
  reconnect: "Your bank needs you to sign in again.",
  relink: "Your bank connection ended.",
  // Production pilot, no room left for a new link (lib/plaid/offer.ts).
  pilotNoRoom: "To connect a bank again, ask the Cense team for a new pilot spot.",
  pilotLastLink: "You can’t connect a bank again without a new pilot spot.",
  // Production pilot: the exchange failed after it used the student's spot.
  pilotLinkFailed: "That didn’t connect. The Cense team will reset your spot.",
  lastNumbers: "Until then, these are the last numbers we read.",
  plaidCopy: "Plaid keeps its own copy of what it shared. Manage it at my.plaid.com.",
} as const;
