// The public privacy policy at /privacy. The source of truth is the team's
// "Cense Privacy Policy" Google Doc, which holds this same text. The BU/MIT
// Student Innovations Law Clinic cleared it for the pilot on Dec 3, 2026, with
// four disclosures: what Plaid keeps, not financial advice, card links, and
// consent before recording. It describes main once #184 (masked account
// numbers, server-only saves) and #190 (several banks) are merged. When a
// change alters what Cense keeps, update the Doc and this file in the same
// pull request.

export const PRIVACY_EMAIL = "privacy@censefinance.com";
export const PLAID_PRIVACY_URL = "https://plaid.com/legal/#end-user-privacy-policy";

// Set to the day this version goes live.
export const POLICY_UPDATED = "December 6, 2026";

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
  "This policy says what Cense collects, why, who handles it, how long we keep it, and how to delete it. Questions: ",
  email,
  ".",
];

export const POLICY_SECTIONS: readonly PolicySection[] = [
  {
    id: "who-we-are",
    title: "Who we are",
    blocks: [
      { kind: "p", text: ["Cense (censefinance.com) helps college students choose and manage a first credit card and see what’s safe to spend. It is run by Benjamin Brosnahan and the Cense team (“Cense”, “we”, “us”)."] },
    ],
  },
  {
    id: "not-financial-advice",
    title: "Not financial advice",
    blocks: [
      { kind: "p", text: ["Cense is an educational tool, not a financial advisor, and nothing in it is financial, investment, tax, legal or credit advice. It shows you your own numbers and general next steps based on published rules of thumb. Card matches come from your answers and each card’s published terms, and the issuer alone decides whether you are approved."] },
    ],
  },
  {
    id: "what-we-collect",
    title: "What we collect and why",
    blocks: [
      {
        kind: "rows",
        rows: [
          {
            what: "Your account: email address, and a password if you set one (stored only as a hash). With Sign in with Google, Google also sends your name and photo; we use only your email",
            why: "To sign you in and send the emails you ask for.",
            where: "Supabase",
          },
          {
            what: "Quiz answers: age group (18 to 20, or 21 or over), income range, student status, credit history, a recent denial, deposit, and, if you answer them, spending areas and a monthly spending range",
            why: "To match you with cards and estimate their rewards. Spending answers never go to analytics.",
            where: "Supabase",
          },
          {
            what: "Your results: the card match, why, and the answers behind it",
            why: "So you can see it again, and so we can explain how it was made.",
            where: "Supabase",
          },
          {
            what: "Cards you track: name, status (applied, approved, denied) and dates, credit limit, a spend limit if you set one, statement and payment due days, autopay, and, if denied, the reason you pick and an optional note",
            why: "To build your plan and time your reminders.",
            where: "Supabase",
          },
          {
            what: "Issuer links you open: which card and link, and when",
            why: "To learn whether our matches help.",
            where: "Supabase, PostHog",
          },
          {
            what: "Your goal (name, amount, date and the monthly amount you accept) and the plan steps you finish",
            why: "To build your plan and show your progress.",
            where: "Supabase",
          },
          {
            what: "Reminders and settings: which reminders you get, when they were sent and what you did with them, which kinds are on, unsubscribes and your Analytics choice",
            why: "To send reminders, stop when you ask, and cap how many we send.",
            where: "Supabase, Resend",
          },
          {
            what: "Bank data, only if you link a bank: see “Linking your bank” below",
            why: "To show what’s safe to spend.",
            where: "Supabase",
          },
          {
            what: "Questions you type to Ask Penny",
            why: "To answer them. The question goes to Anthropic and is not stored. We keep only who asked and when, for daily limits.",
            where: "Anthropic (question only)",
          },
          {
            what: "Usage: pages, taps, a screen recording with your typing hidden, browser and device type, and error reports",
            why: "To find what is confusing or broken.",
            where: "PostHog",
          },
          {
            what: "Technical logs, like IP address and time, and sign-in attempts kept as keyed hashes",
            why: "To run and secure the service, and to limit sign-in tries.",
            where: "Vercel, Supabase",
          },
        ],
      },
      { kind: "p", lead: "Cookies.", text: ["Sign-in cookies keep you signed in, and scripts on the page cannot read them. PostHog keeps a random ID in your browser’s storage. No ad cookies."] },
    ],
  },
  {
    id: "what-we-never-collect",
    title: "What we never collect",
    blocks: [
      {
        kind: "list",
        items: [
          ["Your Social Security number or date of birth."],
          ["Full card or bank account numbers, or bank logins. If a bank’s description of a transaction includes a long account or reference number, we keep only its last 4 digits."],
          ["Your credit report or score. Cense never checks your credit."],
          ["Your device’s location. We keep only the city and state a bank lists on a transaction."],
        ],
      },
      { kind: "p", text: ["Ask Penny removes email addresses, Social Security numbers and any number 8 or more digits long before a question leaves Cense."] },
    ],
  },
  {
    id: "sharing",
    title: "Who we share it with",
    blocks: [
      { kind: "p", text: ["We do not sell your data, use it for ads, or send it to card issuers. These providers run parts of Cense for us:"] },
      {
        kind: "list",
        items: [
          ["Supabase: database and sign-in."],
          ["Vercel: hosting and our daily jobs."],
          ["Resend: sends our emails, so it sees your email address and what each email says."],
          ["PostHog: analytics and session recordings, in the US."],
          ["Plaid: bank connection, only if you link a bank. It gets your Cense account ID, never your name or email."],
          ["Anthropic: answers typed Ask Penny questions. It gets the question only, not your name, email or account."],
          ["Google: only if you use Sign in with Google."],
          ["Cloudflare: our domain’s DNS and email forwarding."],
        ],
      },
      { kind: "p", text: ["When you open an issuer’s site from Cense, the issuer sees only that you came from censefinance.com. We may share data when the law requires it."] },
    ],
  },
  {
    id: "card-links",
    title: "Card links",
    blocks: [
      { kind: "p", text: ["Some card links may later pay Cense a fee when you apply or are approved. If one does, we will say so next to it before you open it. A fee never changes which cards you are matched with or their order. Today no link in Cense pays us."] },
    ],
  },
  {
    id: "linking-your-bank",
    title: "Linking your bank (optional)",
    blocks: [
      { kind: "p", text: ["You can link one or more banks through Plaid. You sign in to your bank on Plaid’s screen or your bank’s own, so Cense never sees your bank login, and Cense cannot move money."] },
      { kind: "p", lead: "What we keep.", text: ["An encrypted connection token for each bank; your bank’s name; each account’s name, last 4 digits, type and balance, and whether it counts in safe to spend; your answers about bills, the amount you set aside and any budget amounts you type; a linked card’s statement and due days; and your transactions, starting with up to 2 years of history when you link: date, amount, category, merchant, pending or not, the bank’s description, the other party’s name and the payment app when the bank gives them (for example “Zelle from Jordan Lee”), and the city and state."] },
      { kind: "p", lead: "How we use it.", text: ["Only to show what’s safe to spend, your spending and the transactions behind it, and the bills and income coming up, including finding your paychecks; to fill in your answers about bills, which you can change; and to fill in a linked card’s statement and due days. The description and the other party’s name tell money from family apart from moves between your own accounts. We never share, sell or use it for ads, and we never send it to an AI model."] },
      { kind: "p", lead: "How updates work.", text: ["Cense reads Plaid’s copy of your accounts when you link a bank, when you open Home and the numbers are more than an hour old, and when you tap Refresh now. When Plaid tells us your bank has something new, we check that the notice really came from Plaid and ask you to refresh. Our team does not start updates on its own. If your connection gets stuck or you ask us for help, someone on our team may start one for your account, and we record each time."] },
      { kind: "p", lead: "What Plaid keeps.", text: [
        "Plaid may keep your bank login and the data it collects from your bank, under ",
        { text: "Plaid’s End User Privacy Policy", href: PLAID_PRIVACY_URL },
        ". You can see and remove apps connected through Plaid at ",
        { text: "my.plaid.com", href: "https://my.plaid.com" },
        ".",
      ] },
      { kind: "p", lead: "Disconnecting.", text: ["Disconnect one bank or all of them from Accounts in your profile. We delete that bank’s balances, transactions and account choices at once, and keep only its encrypted token until Plaid confirms the connection is removed. Your answers about bills stay until your last bank is disconnected, and the statement and due days we filled in on your cards stay until you change them."] },
    ],
  },
  {
    id: "analytics",
    title: "Analytics and session replay",
    blocks: [
      { kind: "p", text: ["We use PostHog to see where students get stuck: pages viewed, taps, and a replay of the screen. Hidden from it:"] },
      {
        kind: "list",
        items: [
          ["Everything you type."],
          ["Text that repeats your answers, card status, credit limit or email."],
          ["What the app sends and receives behind the screen."],
          ["Anything after “?” or “#” in a web address."],
        ],
      },
      { kind: "p", text: ["PostHog knows you by a random ID, linked to your Cense account ID once you sign in, never your email or name. Events say what you did, such as the card you were matched with or the result you reported, never your answers, credit limit or notes. Analytics passes through our own site first, which never forwards your sign-in cookie or IP address, and we turn off PostHog’s location lookup."] },
      { kind: "p", text: ["To turn analytics and recordings off, use the Analytics switch under Security and privacy. A Global Privacy Control or Do Not Track signal from your browser turns them off for your account the next time you open Cense signed in."] },
    ],
  },
  {
    id: "emails",
    title: "Emails and how to stop them",
    blocks: [
      { kind: "p", text: ["We send sign-in codes and password reset links when you ask, a confirmation when you set up reminders, and reminders: before a statement closes, before a payment is due (skipped while autopay is on), an autopay check, and a reapply date you pick, at most one a day. Tap Unsubscribe in any reminder to stop them all, or turn kinds off under Reminder settings."] },
    ],
  },
  {
    id: "calls",
    title: "Calls and interviews",
    blocks: [
      { kind: "p", text: ["If you take part in an interview or test session, we ask before recording and record only if you agree. You can say no and still take part. We keep the notes, transcripts and recordings to improve Cense, share them only within the team, and keep them until you ask us to delete yours."] },
    ],
  },
  {
    id: "retention",
    title: "How long we keep data",
    blocks: [
      {
        kind: "list",
        items: [
          ["Your account and everything in it: until you delete it. We delete database records at once and ask PostHog to delete your analytics and recordings, which follows within 30 days."],
          ["Bank data: until you disconnect that bank or delete your account. We don’t delete a transaction for being old, so you can look back through your history."],
          ["Session recordings: 30 days."],
          ["Ask Penny and email limit records (who and when): 4 days. Sign-in attempt records: 3 days."],
          ["A denial reason and note: until the card is no longer marked denied."],
          ["Interview notes, transcripts and recordings: until you ask us to delete them."],
          ["Provider logs at Resend, Vercel and Supabase: under their own policies."],
        ],
      },
      { kind: "p", text: ["We plan to delete accounts that go 24 months without a sign-in, emailing you 30 days and 7 days before, and will update this policy when that starts."] },
    ],
  },
  {
    id: "your-choices",
    title: "Your choices",
    blocks: [
      {
        kind: "list",
        items: [
          ["See your data in the app, or email us for a full copy."],
          ["Fix it: retake the quiz, change your budget answers, or update a card in the app."],
          [
            "Delete it: use Delete my account under Security and privacy, or email ",
            email,
            " from your account’s address.",
          ],
          ["Stop reminders or analytics any time, as described above."],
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
          ["You can see and change only your own records. The database enforces this with row level security."],
          ["Bank tokens and transactions sit in a part of the database that student accounts cannot reach, and only our server saves transactions."],
          ["Bank tokens are encrypted before they are stored, with a key kept outside the database."],
          ["Data is encrypted in transit and at rest, and passwords are stored only as hashes."],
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
      { kind: "p", text: ["Cense is for college students 18 and over. If we learn an account belongs to someone under 18, we delete it."] },
    ],
  },
  {
    id: "changes",
    title: "Changes to this policy",
    blocks: [
      { kind: "p", text: [
        "We post changes here with a new date, and email you before big changes take effect. Questions: ",
        email,
        ".",
      ] },
    ],
  },
];

// Every sentence of the page, for tests and for checking against the Doc.
export function policyText(): string {
  const rich = (r: Rich) => r.map((s) => (typeof s === "string" ? s : s.text)).join("");
  return [
    rich(POLICY_INTRO),
    ...POLICY_SECTIONS.flatMap((section) => [
      section.title,
      ...section.blocks.flatMap((block) => {
        if (block.kind === "p") return [`${block.lead ?? ""} ${rich(block.text)}`.trim()];
        if (block.kind === "list") return block.items.map(rich);
        return block.rows.flatMap((row) => [row.what, row.why, row.where]);
      }),
    ]),
  ].join("\n");
}
