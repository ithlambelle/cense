import { findCard } from "@/lib/cards/catalog";
import { moneyAmount } from "@/lib/money";
import { applicationPath, deniedPath, REMINDER_PARAM, reminderArrivalPath, ROUTES, waitingPath } from "@/lib/routes";

import { addDays, nextOnDay, payDownTargetFor } from "./schedule";

// The reminder emails, one per kind, from the reminder copy (draft 2, Oct 24).
// Short on purpose. No live balance anywhere: Cense does not have one yet.
// Every email ends with the reminder settings and unsubscribe links. The one
// button says "Open Cense" and opens Updates, where the same reminder is a
// card with its action and a Snooze (Flow B). Its link carries the email's
// kind, so the visit is counted, and nothing about the student; only the
// unsubscribe link carries a signed token. The check-ins while a student
// waits on an issuer (heard_back, letter_check) instead have buttons that
// open that application's own screens to answer on; those links carry the
// application's id, which opens nothing without the student's sign-in.

export type ReminderEmailKind = "statement_closing" | "payment_due" | "check_autopay" | "reapply" | "heard_back" | "letter_check";

export type ReminderEmailInput = {
  kind: ReminderEmailKind;
  // The date the reminder is about (YYYY-MM-DD): the closing, due, first
  // statement or reapply date.
  occurrence: string;
  cardId: string | null;
  cardName: string | null;
  creditLimitCents: number | null;
  // The monthly spend limit the student saved: the pay-down target when set.
  spendLimitCents?: number | null;
  autopayStatus: string;
  paymentDueDay: number | null;
  // The card application, for the check-ins' buttons, which open its own
  // screens. Without it they open Updates, as every other email does.
  applicationId?: string | null;
};

export type ReminderEmailLinks = {
  // The app's address, for example https://censefinance.com (no trailing slash).
  appUrl: string;
  unsubscribeUrl: string;
};

export type ReminderEmail = { subject: string; html: string; text: string };

const BUREAUS_URL = "https://www.experian.com/blogs/ask-experian/credit-card-balance-vs-utilization/";
const SIGN_OFF = "Penny ;)";

// Why the student is getting it, in the footer.
const WHY: Record<ReminderEmailKind, string> = {
  statement_closing: "statement reminders are on",
  payment_due: "payment reminders are on",
  check_autopay: "the autopay check is on",
  reapply: "you set a reapply reminder",
  heard_back: "application updates are on",
  letter_check: "application updates are on",
};

// A calendar date as "Fri" or "Fri, Nov 12". The date is already on the
// student's calendar, so it is formatted as is, never shifted.
function weekday(date: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}
function longDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00Z`));
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

// Text in the email, kept as plain text and HTML side by side. HTML parts
// are built only from escaped values.
type Part =
  | { type: "p"; text: string; html: string }
  | { type: "list"; items: { text: string; html: string }[] }
  | { type: "button" }
  // Buttons to the app's own screens, each marked with the email's kind (the
  // check-ins). `path` is inside the app, for example /applications/<id>.
  | { type: "links"; links: { label: string; path: string }[] };

const BUTTON_LABEL = "Open Cense";
const button: Part = { type: "button" };

const p = (text: string, html = escapeHtml(text)): Part => ({ type: "p", text, html });
const b = (value: string) => `<strong>${escapeHtml(value)}</strong>`;

type Content = { subject: string; preview: string; parts: Part[] };

// The same parts for an email that is not about a card (the next step
// email, next-step-email.ts), so it is built and laid out exactly as these.
export type EmailContent = Content;
export { b as emailBold, button as openCenseButton, p as emailParagraph };

function content(input: ReminderEmailInput): Content {
  const catalogCard = input.cardId ? findCard(input.cardId) : undefined;
  const card = input.cardName ?? catalogCard?.name ?? "card";
  const issuerApp = catalogCard ? `your ${catalogCard.brand} app` : "your card's app";
  const day = weekday(input.occurrence);
  const date = longDate(input.occurrence);

  // The check-ins' buttons open the application's own screens; without its
  // id, the usual Open Cense to Updates.
  const appLinks = (links: { label: string; path: string }[]): Part => (input.applicationId ? { type: "links", links } : button);

  switch (input.kind) {
    case "statement_closing": {
      const targetCents = payDownTargetFor(input.creditLimitCents, input.spendLimitCents ?? null);
      const target = targetCents === null ? null : moneyAmount(targetCents);
      const tail = "Bureaus love a low number like a retriever loves a tennis ball.";
      return {
        subject: `Your statement closes ${day}. Quick move?`,
        preview: target ? `Pay down to ${target} first. Your score says thanks.` : "Pay it down first. Your score says thanks.",
        parts: [
          p("Hey,"),
          p(
            `Your ${card} statement closes ${date}. Whatever you owe that day is usually what the credit bureaus see (${BUREAUS_URL}).`,
            `Your ${escapeHtml(card)} statement closes ${escapeHtml(date)}. Whatever you owe that day is <a href="${BUREAUS_URL}">usually what the credit bureaus see</a>.`,
          ),
          target
            ? p(
                `So pay it down to ${target} or less in ${issuerApp} before then. ${tail}`,
                `So pay it down to ${b(`${target} or less`)} in ${escapeHtml(issuerApp)} before then. ${escapeHtml(tail)}`,
              )
            : p(`So pay it down in ${issuerApp} before then. ${tail}`),
          button,
        ],
      };
    }
    case "payment_due": {
      if (input.autopayStatus === "on") {
        return {
          subject: `Due ${day}. Autopay's got it.`,
          preview: "Just make sure checking can cover it.",
          parts: [
            p(`Your ${card} payment is due ${date}. Autopay pays the full balance, so just make sure checking can cover it. Autopay with an empty account is a vending machine with no snacks.`),
            button,
          ],
        };
      }
      return {
        subject: `Your payment's due ${day}`,
        preview: "Pay the full statement balance and interest gets $0.",
        parts: [
          p(`Your ${card} payment is due ${date}. Pay the full statement balance and interest gets $0. Short this month? Pay at least the minimum to dodge the late fee.`),
          button,
        ],
      };
    }
    case "check_autopay": {
      // The first payment due after the first statement closes.
      const due = input.paymentDueDay ? longDate(nextOnDay(input.paymentDueDay, addDays(input.occurrence, 1))) : "the due date";
      const balance = `pay it in full by ${due} and you pay $0 interest.`;
      const minimum = "dodges the late fee, but interest hits the rest. Tempting? Yes. Smart? NO.";
      return {
        subject: "Your first statement is here. Let's make Cense of it.",
        preview: "Two numbers matter.",
        parts: [
          p(`Hey, your ${card} just sent its first statement. Two numbers matter:`),
          {
            type: "list",
            items: [
              { text: `Statement balance: ${balance}`, html: `${b("Statement balance:")} ${escapeHtml(balance)}` },
              { text: `Minimum payment: ${minimum}`, html: `${b("Minimum payment:")} ${escapeHtml(minimum)}` },
            ],
          },
          p("Is autopay set to the full statement balance?"),
          button,
        ],
      };
    }
    case "reapply":
      // Not in the copy note yet: placeholder wording for Ben to replace.
      return {
        subject: "Today's the day you picked to reapply",
        preview: "Check your plan first. It takes a minute.",
        parts: [
          p(`You asked us to check in today about reapplying for ${card}. Check your plan first. It takes a minute.`),
          button,
        ],
      };
    case "heard_back": {
      // Mark result's own words for its three choices.
      const id = input.applicationId ?? "";
      return {
        subject: "Heard back yet?",
        preview: "Tell us what the issuer decided.",
        parts: [
          p(`Has the issuer decided on your ${card} application? Tap one and we'll take it from there.`),
          appLinks([
            { label: "I was approved", path: `${applicationPath(id)}?choice=approved` },
            { label: "I was denied", path: `${applicationPath(id)}?choice=denied` },
            { label: "I haven't heard yet", path: waitingPath(id) },
          ]),
          p("No answer yet is normal. By law, an issuer has to tell you within 30 days of getting your completed application."),
        ],
      };
    }
    case "letter_check":
      return {
        subject: "Has your letter come?",
        preview: "It says why. That's your next step.",
        parts: [
          p(`The issuer's letter about your ${card} application says why it was denied. Got it? Tell us the reason and we'll set up your next steps.`),
          appLinks([{ label: "I got my letter", path: deniedPath("options", input.applicationId ?? null) }]),
          p("Still waiting? Letters can take up to 30 days. Watch your mail and email."),
        ],
      };
  }
}

const STYLE = {
  body: "margin:0;padding:24px 16px;background:#ffffff;color:#1a1a1a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5;",
  button: "display:inline-block;margin:0 8px 8px 0;padding:10px 18px;border-radius:999px;background:#1a1a1a;color:#ffffff;text-decoration:none;font-weight:600;",
  footer: "margin-top:32px;color:#6b6b6b;font-size:13px;",
  footerLink: "color:#6b6b6b;",
};

export function buildReminderEmail(input: ReminderEmailInput, links: ReminderEmailLinks): ReminderEmail {
  return layoutEmail(content(input), { kind: input.kind, why: WHY[input.kind], buttonPath: reminderArrivalPath(input.kind) }, links);
}

// The one layout every email from the daily job has: the parts, the sign-off,
// then why the student is getting it with the Reminder settings and
// Unsubscribe links. `buttonPath` is where "Open Cense" goes, inside the app;
// `kind` marks the other buttons' links so the visit is counted.
export function layoutEmail(
  { subject, preview, parts }: EmailContent,
  { kind, why, buttonPath }: { kind: string; why: string; buttonPath: string },
  links: ReminderEmailLinks,
): ReminderEmail {
  const appLink = `${links.appUrl}${buttonPath}`;
  const settingsLink = `${links.appUrl}${ROUTES.reminderSettings}`;
  const footerText = `You're getting this because ${why}.`;

  // A button to one of the app's screens, marked with the email's kind so
  // the visit is counted (ReminderArrival) and the mark then dropped.
  const markedLink = (path: string) => `${links.appUrl}${path}${path.includes("?") ? "&" : "?"}${REMINDER_PARAM}=${kind}`;

  const textParts = parts.map((part) => {
    if (part.type === "p") return part.text;
    if (part.type === "list") return part.items.map((item) => `- ${item.text}`).join("\n");
    if (part.type === "links") return part.links.map((link) => `${link.label}: ${markedLink(link.path)}`).join("\n");
    return `${BUTTON_LABEL}: ${appLink}`;
  });
  const text = [
    ...textParts,
    SIGN_OFF,
    `${footerText}\nReminder settings: ${settingsLink}\nUnsubscribe: ${links.unsubscribeUrl}`,
  ].join("\n\n");

  const htmlParts = parts.map((part) => {
    if (part.type === "p") return `<p>${part.html}</p>`;
    if (part.type === "list") return `<ul>${part.items.map((item) => `<li>${item.html}</li>`).join("")}</ul>`;
    if (part.type === "links") {
      return `<p>${part.links
        .map((link) => `<a href="${escapeHtml(markedLink(link.path))}" style="${STYLE.button}">${escapeHtml(link.label)}</a>`)
        .join(" ")}</p>`;
    }
    return `<p><a href="${escapeHtml(appLink)}" style="${STYLE.button}">${escapeHtml(BUTTON_LABEL)}</a></p>`;
  });
  const html = [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>`,
    `<body style="${STYLE.body}">`,
    // the inbox preview line, hidden in the email itself
    `<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preview)}</div>`,
    `<div style="max-width:480px;margin:0 auto;">`,
    ...htmlParts,
    `<p>${escapeHtml(SIGN_OFF)}</p>`,
    `<p style="${STYLE.footer}">${escapeHtml(footerText)} <a href="${escapeHtml(settingsLink)}" style="${STYLE.footerLink}">Reminder settings</a> · <a href="${escapeHtml(links.unsubscribeUrl)}" style="${STYLE.footerLink}">Unsubscribe</a></p>`,
    `</div></body></html>`,
  ].join("");

  return { subject, html, text };
}
