// The public privacy policy at /privacy. The source of truth is the team's
// "Cense Privacy Policy" Google Doc, reviewed by the BU/MIT Student
// Innovations Law Clinic (Dec 3, 2026: fine for the pilot with four
// disclosures: what Plaid keeps, not financial advice, card links, and
// consent before recording calls). This page says only what is true on main
// today; when a change alters what Cense keeps, update the Doc and this file
// in the same pull request.

export const PRIVACY_EMAIL = "privacy@censefinance.com";
export const PLAID_PRIVACY_URL = "https://plaid.com/legal/#end-user-privacy-policy";

// Set to the day this version goes live.
export const POLICY_UPDATED = "December 5, 2026";

export type Segment = string | { text: string; href: string };
export type Rich = readonly Segment[];

export type PolicyRow = { what: string; why: string; where: string };

export type PolicyBlock =
  | { kind: "p"; text: Rich; lead?: string }
  | { kind: "list"; items: readonly Rich[] }
  | { kind: "rows"; rows: readonly PolicyRow[] };

export type PolicySection = { id: string; title: string; blocks: readonly PolicyBlock[] };

const email: Segment = { text: PRIVACY_EMAIL, href: `mailto:${PRIVACY_EMAIL}` };

export const POLICY_INTRO: Rich = [
  "This policy says what Cense collects, why, who handles it for us, how long we keep it, and how to delete it. Questions: ",
  email,
  ".",
];

export const POLICY_SECTIONS: readonly PolicySection[] = [
  {
    id: "who-we-are",
    title: "Who we are",
    blocks: [
      {
        kind: "p",
        text: [
          "Cense (censefinance.com) helps college students choose and manage a first credit card and see what’s safe to spend. It is run by Benjamin Brosnahan and the Cense team (“Cense”, “we”, “us”).",
        ],
      },
    ],
  },
  {
    id: "not-financial-advice",
    title: "Not financial advice",
    blocks: [
      {
        kind: "p",
        text: [
          "Cense is an educational tool, not a financial advisor. Nothing in Cense is financial, investment, tax, legal or credit advice. Cense shows you your own numbers and general next steps based on published rules of thumb, with the source shown where we use one. A card match comes from the answers you give and the card’s published terms, and the issuer alone decides whether you are approved. For advice about your own situation, talk to a qualified professional.",
        ],
      },
    ],
  },
  {
    id: "what-we-collect",
    title: "What we collect and why",
    blocks: [
      {
        kind: "rows",
        rows: [
          { what: "Email address", why: "To sign you in and send the emails you ask for.", where: "Supabase" },
          { what: "Password, if you set one", why: "To sign you in. Stored only as a hash.", where: "Supabase" },
          {
            what: "Name and profile photo, if you use Google",
            why: "Google sends them with your email. We use only your email.",
            where: "Supabase",
          },
          {
            what: "Quiz answers: age group (18 to 20, or 21 or over), income range, student status, credit history, a recent denial, deposit, and, if you answer it, up to two spending areas and a monthly spending range",
            why: "To match you with cards and estimate their rewards.",
            where: "Supabase",
          },
          {
            what: "Your results: the card match, why, and the answers behind it",
            why: "So you can see it again, and so we can explain how it was made. Analytics records the top card and how well it fits, never the answers behind it.",
            where: "Supabase",
          },
          {
            what: "Issuer links you open: which card, which link, when",
            why: "To learn if our matches help.",
            where: "Supabase, PostHog",
          },
          {
            what: "Cards you track: name, status (applied, approved, denied) and when each happened, credit limit, and a monthly spend limit if you set one",
            why: "To build your plan and reminders. Analytics records whether you applied and the result you report, never the credit limit.",
            where: "Supabase",
          },
          {
            what: "If denied: the reason you pick and an optional note (200 characters at most)",
            why: "To show the right next steps. Analytics records only whether you know the reason, are waiting for the letter, or think it was a mistake.",
            where: "Supabase",
          },
          {
            what: "Card setup: statement closing day, payment due day, and whether autopay is on and what it pays",
            why: "To time your reminders.",
            where: "Supabase",
          },
          {
            what: "Your goal: which goal, its name, amount and date, and the monthly amount you accept",
            why: "To build your plan.",
            where: "Supabase",
          },
          { what: "Plan steps you finish", why: "To show your progress.", where: "Supabase" },
          {
            what: "Reminders and settings: which ones, when sent, whether you acted on, read, snoozed or dismissed them, which kinds are on, when you unsubscribed, your Analytics choice, and when each confirmation email went out",
            why: "To send reminders, stop when you ask, and cap how many we send.",
            where: "Supabase, Resend",
          },
          {
            what: "If you link a bank: see “Linking your bank” below",
            why: "To show what’s safe to spend, your monthly spending and the bills and income coming up.",
            where: "Supabase",
          },
          {
            what: "Questions you type to Ask Penny",
            why: "To answer them. Sent to Anthropic and not stored. We keep only who asked and when, for daily limits, and delete those records within 4 days.",
            where: "Anthropic (question only)",
          },
          {
            what: "Usage: pages, taps, a screen recording with your typing hidden, request timing, browser and device type, and error reports",
            why: "To find what is confusing or broken.",
            where: "PostHog",
          },
          {
            what: "Technical logs, like IP address and time, and sign-in attempts kept as keyed hashes of your email and IP address",
            why: "To run and secure the service, and to limit sign-in tries.",
            where: "Vercel, Supabase",
          },
        ],
      },
      { kind: "p", text: ["Spending answers are never sent to analytics."] },
      {
        kind: "p",
        lead: "Cookies and browser storage.",
        text: [
          "Sign-in cookies from Supabase keep you signed in, and a short-lived cookie (10 minutes) protects Sign in with Google. Scripts on the page cannot read them. PostHog keeps a random ID in your browser’s local storage and session IDs in the tab’s session storage, not a cookie. Your browser tab keeps a short note with a card’s ID when you open an issuer’s site or set a reapply reminder; logging out clears it. No ad cookies.",
        ],
      },
    ],
  },
  {
    id: "what-we-never-collect",
    title: "What we never collect",
    blocks: [
      {
        kind: "list",
        items: [
          ["Your Social Security number."],
          ["Your date of birth. We only ask if you are 18 to 20, or 21 or over."],
          [
            "Full card or bank account numbers, or bank logins. We never ask for them, though a bank’s own description of a transaction can include an account number.",
          ],
          ["Your credit report or score. Cense never checks your credit."],
          [
            "Your device’s location. We keep only the city and state your bank lists on a transaction, and the bank’s own description, which can name a merchant’s city.",
          ],
        ],
      },
      {
        kind: "p",
        text: [
          "If you type an email address, a Social Security number or any number 8 or more digits long into Ask Penny, we remove it before the question leaves Cense.",
        ],
      },
    ],
  },
  {
    id: "sharing",
    title: "Who we share it with",
    blocks: [
      {
        kind: "p",
        text: ["We do not sell your data. We do not use it for ads. We do not send it to card issuers. These providers run parts of Cense for us:"],
      },
      {
        kind: "list",
        items: [
          ["Supabase: database and sign-in."],
          ["Vercel: hosting and our daily jobs."],
          [
            "Resend: sends sign-in codes, password reset links, reminder confirmations and reminders, so it sees your email address and what each email says (card name, dates, a suggested pay-down amount).",
          ],
          ["PostHog: analytics and session recordings, in the US."],
          ["Google: only if you choose Sign in with Google."],
          ["Anthropic: answers typed Ask Penny questions. It gets the question only, not your name, email or account."],
          ["Plaid: bank connection, only if you link a bank. It gets your Cense account ID, never your name or email."],
          ["Cloudflare: runs our domain’s DNS and forwards email sent to our privacy address."],
        ],
      },
      { kind: "p", text: ["When you open an issuer’s site from Cense, the issuer sees only that you came from censefinance.com."] },
      { kind: "p", text: ["We may share data when the law requires it."] },
    ],
  },
  {
    id: "card-links",
    title: "Card links",
    blocks: [
      {
        kind: "p",
        text: [
          "Some links to card issuers may later pay Cense a fee when you apply or are approved. When a link can pay Cense, we will say so next to it before you open it. Whether a link pays us never changes which cards you are matched with or their order: matches come only from your answers and each card’s published terms. Today no link in Cense pays us.",
        ],
      },
    ],
  },
  {
    id: "linking-your-bank",
    title: "Linking your bank (optional)",
    blocks: [
      {
        kind: "p",
        text: [
          "You can link a bank through Plaid to see what’s safe to spend. You sign in to your bank on Plaid’s screen or your bank’s own; Cense never sees your bank login and cannot move money.",
        ],
      },
      {
        kind: "p",
        lead: "What we keep.",
        text: [
          "An encrypted connection token; each account’s name, last 4 digits, type and balance; your bank’s name; your answers about who covers which bills, with each bill’s amount and due day; the amount you set aside and any budget amounts you type in; for a linked credit card, its statement closing day and payment due day; and your transactions, starting with up to 2 years of history when you link: date, amount, category, merchant name, pending or not, the bank’s description, the other party’s name when the bank gives one (for example “Zelle from Jordan Lee”), the payment app used, and the city and state when the bank gives them. We never keep full routing numbers, or a street address or map location for a transaction.",
        ],
      },
      {
        kind: "p",
        lead: "How we use it.",
        text: [
          "Only to show what’s safe to spend, your monthly spending and the transactions behind it, and the bills and income coming up; to fill in your answers about bills and income, which you can change; and to fill in a linked card’s statement and due days for reminders. We use the description and the other party’s name to tell money from family apart from moves between your own accounts, and to sort spending into categories. We do not share it, sell it or use it for ads.",
        ],
      },
      {
        kind: "p",
        lead: "How updates work.",
        text: [
          "Cense reads Plaid’s copy of your accounts when you link a bank, when you open Home and the numbers are more than an hour old, and when you tap Refresh now. When Plaid tells us your bank has something new, we check that the notice really came from Plaid and show a note asking you to refresh. Cense has no tool for anyone on our team to start an update for you.",
        ],
      },
      {
        kind: "p",
        lead: "What Plaid keeps.",
        text: [
          "Plaid, not Cense, handles your bank sign-in. Plaid may keep your bank login details and the account and transaction data it collects from your bank, under ",
          { text: "Plaid’s End User Privacy Policy", href: PLAID_PRIVACY_URL },
          ". Cense receives from Plaid only what is listed above, using a connection token that Cense stores encrypted, and only reads it. You can see and remove apps connected through Plaid at ",
          { text: "my.plaid.com", href: "https://my.plaid.com" },
          ".",
        ],
      },
      {
        kind: "p",
        lead: "Disconnecting.",
        text: [
          "Disconnect any time from Accounts in your profile. We delete your bank data at once and keep only the encrypted connection token until Plaid confirms it has removed the connection, retrying daily. The statement and due days we filled in on your cards stay until you change them or delete your account. Deleting your account does the same.",
        ],
      },
    ],
  },
  {
    id: "analytics",
    title: "Analytics and session replay",
    blocks: [
      {
        kind: "p",
        text: [
          "We use PostHog to see how students use Cense: pages viewed, taps, and where people get stuck. It also records sessions, a replay of the screen as you use it. Hidden from it:",
        ],
      },
      {
        kind: "list",
        items: [
          ["Everything you type, including email, password, codes, card name, credit limit and notes."],
          ["Text that repeats your answers, card status, credit limit or email."],
          ["What the app sends and receives behind the screen."],
          ["Anything after “?” or “#” in a web address."],
        ],
      },
      {
        kind: "p",
        text: [
          "PostHog knows you by a random ID, linked to your Cense account ID once you sign in, never your email or name. We turn off PostHog’s location lookup. Analytics from your browser passes through our own site first, which forwards only basic technical details and never your sign-in cookie or IP address.",
        ],
      },
      {
        kind: "p",
        text: [
          "To turn analytics and recordings off, use the Analytics switch under Security and privacy in your settings. If your browser sends a Global Privacy Control or Do Not Track signal, we turn analytics off for your account the next time you open Cense signed in, including the few events our server sends.",
        ],
      },
    ],
  },
  {
    id: "emails",
    title: "Emails and how to stop them",
    blocks: [
      {
        kind: "list",
        items: [
          ["Sign-in codes, sign-up codes and password reset links, only when you ask, and a confirmation when you set up payment or reapply reminders."],
          [
            "Reminders: 3 days before a statement closes, 3 days before a payment is due (skipped while autopay is on), an autopay check after your first statement, and a reapply date you pick. At most one a day.",
          ],
        ],
      },
      {
        kind: "p",
        text: [
          "To stop reminders, tap Unsubscribe at the bottom of any reminder, or use your inbox’s unsubscribe button. That stops them all. You can also turn statement, payment and autopay check reminders off under Reminder settings.",
        ],
      },
    ],
  },
  {
    id: "calls",
    title: "Calls and interviews",
    blocks: [
      {
        kind: "p",
        text: [
          "If you take part in a call, interview or test session with the Cense team, we ask before recording and record only if you agree. You can say no and still take part. A recording may be transcribed by a meeting notes service. We use recordings, transcripts and notes only to improve Cense, never share them outside the team, and delete yours when you ask.",
        ],
      },
    ],
  },
  {
    id: "retention",
    title: "How long we keep data",
    blocks: [
      {
        kind: "list",
        items: [
          [
            "Your account and everything in it: until you delete your account. Database records are deleted at once, and we ask PostHog to delete your analytics and recordings, which follows within 30 days.",
          ],
          [
            "Bank data, if you link a bank: until you disconnect or delete your account. We don’t delete a transaction just because it is old, so you can look back through your history.",
          ],
          ["Ask Penny records (who asked and when) and confirmation email records: deleted within 4 days."],
          ["Denial reason and note: cleared when a card is no longer marked denied."],
          ["Quiz answers: one saved copy, replaced when you change it. Each result keeps the answers it used."],
          ["Session recordings: 30 days."],
          ["Sign-in attempt records (keyed hashes): deleted within 3 days."],
          ["Email and technical logs: kept by Resend, Vercel and Supabase under their own policies."],
        ],
      },
      {
        kind: "p",
        text: [
          "We plan to delete accounts that go 24 months without a sign-in, emailing you 30 days and 7 days before. We will update this policy when that starts.",
        ],
      },
    ],
  },
  {
    id: "your-choices",
    title: "Your choices",
    blocks: [
      {
        kind: "list",
        items: [
          ["See your data: your account screen shows your email and cards. Email us for a full copy."],
          ["Fix it: retake the quiz, or update a card’s status, limit, days or autopay in the app."],
          [
            "Delete it: use Delete my account under Security and privacy, or email ",
            email,
            " from your account’s address.",
          ],
          ["Stop emails: unsubscribe any time."],
          ["Analytics: turn it off with the Analytics switch under Security and privacy."],
        ],
      },
    ],
  },
  {
    id: "security",
    title: "Security",
    blocks: [
      {
        kind: "list",
        items: [
          [
            "You can see and change only your own records. The database enforces this with row level security, and bank tokens and transactions sit in a separate part of the database that student accounts cannot read directly.",
          ],
          ["Data is encrypted in transit (HTTPS) and at rest."],
          ["Passwords are stored as hashes, never as plain text, and scripts on the page cannot read your sign-in cookie."],
          ["Bank connection tokens are encrypted by our server before they are stored, and the key is never kept in the database."],
          ["Notices from Plaid are checked for Plaid’s signature before we act on them."],
        ],
      },
      { kind: "p", text: ["No system is perfect. If a breach affects your data, we will tell you as the law requires."] },
    ],
  },
  {
    id: "under-18",
    title: "Students under 18",
    blocks: [
      {
        kind: "p",
        text: [
          "Cense is for college students 18 and over. We do not knowingly collect data from anyone under 18, and if we learn an account belongs to someone under 18, we will delete it.",
        ],
      },
    ],
  },
  {
    id: "changes",
    title: "Changes to this policy",
    blocks: [
      {
        kind: "p",
        text: ["We will post changes here with a new date. For big changes, we will email you before they take effect. Questions: ", email, "."],
      },
    ],
  },
];

// Every sentence of the page, for tests and for checking against the Doc.
export function policyText(): string {
  const rich = (r: Rich) => r.map((s) => (typeof s === "string" ? s : s.text)).join("");
  return POLICY_SECTIONS.flatMap((section) => [
    section.title,
    ...section.blocks.flatMap((block) => {
      if (block.kind === "p") return [`${block.lead ?? ""} ${rich(block.text)}`.trim()];
      if (block.kind === "list") return block.items.map(rich);
      return block.rows.flatMap((row) => [row.what, row.why, row.where]);
    }),
  ]).join("\n");
}
