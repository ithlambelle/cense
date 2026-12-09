import { ROUTES } from "@/lib/routes";

// Where the top-left back arrow goes (Global G1, decided 2026-11-08), as in
// Android's navigation principles and iOS navigation stacks: inside Cense it
// returns to the screen the student was actually on; it never leaves Cense.
// With no Cense screen behind this one (opened from an email, a typed address
// in a new tab, a reload as the first page) it goes to the screen's logical
// parent instead, replacing this entry, so the parent stands in for the
// history the student never had.

// Screens the arrow never returns to: signing in and out. A student who signed
// in to reach a screen goes to its parent, not back to the sign-in form.
const NEVER_BACK_TO: readonly string[] = [
  ROUTES.signIn,
  ROUTES.signUp,
  ROUTES.forgotPassword,
  ROUTES.resetPasswordConfirm,
  ROUTES.resetPassword,
  ROUTES.start,
  // The first sign-in welcome: once "Let's go" is tapped it never shows again.
  ROUTES.startWelcome,
  ROUTES.accountDeleted,
  ROUTES.signedOut,
];

// The exception: the Privacy Policy, opened from the note under the sign-up or
// sign-in form (Ben, Dec 6). The student is still signed out with the form
// half done, so the arrow returns to it, as the browser's own back would.
const FORMS_THE_POLICY_RETURNS_TO: readonly string[] = [ROUTES.signIn, ROUTES.signUp];

// Only what the arrow needs from a session history entry (Navigation API).
export type HistoryEntry = { url: string | null };

// The Cense screen the student was on before this one, or null when there is
// none to go back to. `entries` are the tab's same-origin history entries, so
// a previous entry that exists is always a Cense screen.
export function previousScreen(entries: readonly HistoryEntry[], index: number, origin: string): URL | null {
  if (index < 1 || index >= entries.length) return null;
  const previous = entries[index - 1]?.url;
  const current = entries[index]?.url;
  if (!previous) return null;
  let url: URL;
  try {
    url = new URL(previous);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  if (url.pathname.startsWith("/api/")) return null;
  if (NEVER_BACK_TO.includes(url.pathname) && !returnsToForm(url, current)) return null;
  // The same address again (a reload pushed twice) would look like nothing happened.
  if (current && url.href === current) return null;
  return url;
}

function returnsToForm(previous: URL, current: string | null): boolean {
  if (!FORMS_THE_POLICY_RETURNS_TO.includes(previous.pathname) || !current) return false;
  try {
    return new URL(current).pathname === ROUTES.privacyPolicy;
  } catch {
    return false;
  }
}

// Names for the screens the arrow can return to, for screen readers ("Back to
// Home"). The screen shows only the arrow.
const SCREEN_NAMES: Record<string, string> = {
  [ROUTES.welcome]: "Welcome",
  [ROUTES.signUp]: "Sign up",
  [ROUTES.signIn]: "Log in",
  [ROUTES.home]: "Home",
  [ROUTES.settings]: "Your account",
  [ROUTES.reminderSettings]: "Reminder settings",
  [ROUTES.privacy]: "Security and privacy",
  [ROUTES.privacyPolicy]: "Privacy Policy",
  [ROUTES.cards]: "Cards",
  [ROUTES.calendar]: "Calendar",
  [ROUTES.results]: "Your match",
  [ROUTES.quiz]: "the quiz",
  [ROUTES.learn]: "Learn",
  [ROUTES.penny]: "Ask Penny",
  [ROUTES.plan]: "your plan",
  [ROUTES.denied]: "Denial options",
  [`${ROUTES.denied}/plan`]: "Plan",
  [`${ROUTES.denied}/fixable`]: "Contact the issuer",
  [`${ROUTES.denied}/no-letter`]: "Waiting on your letter",
  [`${ROUTES.denied}/reminder`]: "Reapply reminder",
  [`${ROUTES.denied}/reminder/saved`]: "Reminder saved",
  [`${ROUTES.denied}/second-look`]: "Second look",
  [ROUTES.safeToSpendConnect]: "Link your bank",
  [ROUTES.safeToSpendSetup]: "Who covers your bills",
  [ROUTES.addCard]: "Add a card",
  [ROUTES.safeToSpend]: "Your money",
  [ROUTES.accounts]: "Accounts",
  [ROUTES.countedAccounts]: "Safe to spend",
  [ROUTES.updates]: "Updates",
  [ROUTES.startLinkBank]: "Link your bank",
  [ROUTES.startNextStep]: "Your next step",
  [ROUTES.startGoal]: "Pick a goal",
  [ROUTES.startPlan]: "Your plan",
};

// One approved card's setup screens (US-10), by the names their own back
// controls use for them ("Back to Card setup", "Back to Your suggestion").
const SETUP_SCREEN_NAMES: Record<string, string> = {
  "": "Card setup",
  "/autopay": "Autopay steps",
  "/autopay/confirm": "Did you turn on autopay?",
  "/autopay/on": "Autopay is on",
  "/spend-limit": "Your credit limit",
  "/spend-limit/suggestion": "Your suggestion",
  "/spend-limit/pick": "Pick your limit",
};

export function screenName(url: URL): string | null {
  const known = SCREEN_NAMES[url.pathname];
  if (known) return known;
  if (/^\/cards\/[^/]+$/.test(url.pathname)) return "Card details";
  if (/^\/applications\/[^/]+$/.test(url.pathname)) return "Mark result";
  if (/^\/applications\/[^/]+\/reminders$/.test(url.pathname)) return "Payment reminders";
  if (/^\/applications\/[^/]+\/waiting$/.test(url.pathname)) return "Waiting to hear";
  if (/^\/updates\/[^/]+$/.test(url.pathname)) return "Update";
  if (/^\/updates\/[^/]+\/snoozed$/.test(url.pathname)) return "Snoozed";
  const setup = /^\/applications\/[^/]+\/setup((?:\/[a-z-]+)*)$/.exec(url.pathname)?.[1];
  if (setup !== undefined && SETUP_SCREEN_NAMES[setup]) return SETUP_SCREEN_NAMES[setup];
  // A Learn topic by its slug's words, as its heading says ("student-loans" is
  // "Student loans"), without loading every answer into each screen.
  const topic = /^\/learn\/([a-z-]+)$/.exec(url.pathname)?.[1];
  if (topic) return topic[0].toUpperCase() + topic.slice(1).replaceAll("-", " ");
  // One answer's page inside a topic (Ask Penny opened from it returns here).
  if (/^\/learn\/[a-z-]+\/[a-z-]+$/.test(url.pathname)) return "the answer";
  return null;
}

// The minimal Navigation API surface used here. Browsers without it (older
// than Chrome 102, Safari 26.2, Firefox 147) fall back to the parent.
type NavigationLike = {
  entries(): HistoryEntry[];
  currentEntry: { index: number } | null;
  addEventListener(type: "currententrychange", listener: () => void): void;
  removeEventListener(type: "currententrychange", listener: () => void): void;
};

export function browserNavigation(): NavigationLike | null {
  if (typeof window === "undefined") return null;
  const navigation = (window as unknown as { navigation?: NavigationLike }).navigation;
  return navigation && typeof navigation.entries === "function" ? navigation : null;
}

// Welcome is the signed-out front door: for a signed-in student it only sends
// them on to Home, so "Back to Welcome" opened Home (persona walk, Nov 25,
// from Your money). It is a back target only for a screen whose own parent is
// Welcome, the signed-out ones (sign in, sign up, the card list).
export function backTarget(previous: URL | null, parentHref: string): URL | null {
  if (previous?.pathname === ROUTES.welcome && parentHref !== ROUTES.welcome) return null;
  return previous;
}

// The previous Cense screen in this tab right now, or null.
export function currentPreviousScreen(): URL | null {
  const navigation = browserNavigation();
  if (!navigation?.currentEntry) return null;
  return previousScreen(navigation.entries(), navigation.currentEntry.index, window.location.origin);
}

// True when the screen behind this one is `href` itself. A button that leads
// to the screen the student just came from then goes back instead of
// replacing: replacing would leave that screen in the history twice, and
// Back from it would seem to do nothing.
export function previousScreenIs(href: string): boolean {
  const previous = currentPreviousScreen();
  if (!previous) return false;
  const target = new URL(href, window.location.origin);
  return previous.pathname === target.pathname && previous.search === target.search;
}
