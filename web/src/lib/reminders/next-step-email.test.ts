// Created with Claude Code (2026-12-09). The next step email's words: every
// step Home can show has a subject and two short lines, and none of them
// carries anything about the student's money.
import { describe, expect, it } from "vitest";

import { NEXT_STEP_COPY } from "@/lib/home/copy";
import { NEXT_STEP_IDS } from "@/lib/home/next-step";

import { buildReminderEmail } from "./email";
import { buildNextStepEmail, NEXT_STEP_EMAIL_COPY, NEXT_STEP_EMAIL_LIMIT, NEXT_STEP_EMAIL_STEPS, nextStepEmailSubject } from "./next-step-email";

const LINKS = { appUrl: "https://app.test", unsubscribeUrl: "https://app.test/api/v1/reminders/unsubscribe?token=abc.def" };

// The student-facing words of an email: its subject and its text part with
// the links' addresses taken out (a token or an id is not copy).
const words = (email: { subject: string; text: string }) => `${email.subject}\n${email.text.replace(/https?:\/\/\S+/g, "")}`;

// Home's own title for each step id (lib/home/copy.ts).
const TITLES: Record<(typeof NEXT_STEP_IDS)[number], string> = {
  link_bank: NEXT_STEP_COPY.linkBank.title,
  check_budget: NEXT_STEP_COPY.checkBudget.title,
  cover_essentials: NEXT_STEP_COPY.coverEssentials.title,
  turn_on_autopay: NEXT_STEP_COPY.turnOnAutopay.title,
  start_emergency_fund: NEXT_STEP_COPY.emergencyFund.title,
  find_a_card: NEXT_STEP_COPY.findCard.title,
  your_goals: NEXT_STEP_COPY.goals.title,
};

describe("the next step email", () => {
  it("has words for all seven of Home's steps", () => {
    expect(Object.keys(NEXT_STEP_EMAIL_COPY).sort()).toEqual([...NEXT_STEP_IDS].sort());
    expect(NEXT_STEP_IDS).toHaveLength(7);
  });

  it.each(NEXT_STEP_IDS)("%s: names the step in Home's own words, in a subject under 50 characters", (step) => {
    const email = buildNextStepEmail(step, LINKS);
    expect(email.subject).toBe(`Your next step: ${TITLES[step]}`);
    expect(email.subject).toBe(nextStepEmailSubject(step));
    expect(email.subject.length).toBeLessThan(50);
    expect(email.text).toContain(`Hey, your next step is waiting on Home: ${TITLES[step]}.`);
    expect(email.html).toContain(`<strong>${TITLES[step]}</strong>`);
  });

  it.each(NEXT_STEP_IDS)("%s: carries no amount, date, digit or name from the bank", (step) => {
    const copy = words(buildNextStepEmail(step, LINKS));
    // no figure of any kind: not a balance, an amount, a percent or a date
    expect(copy).not.toMatch(/[0-9$%]/);
    expect(copy).not.toMatch(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/);
    // no bank or issuer by name
    expect(copy).not.toMatch(/\b(Chase|Capital One|Discover|Bank of America|Wells Fargo|Citi|Amex|American Express|Plaid|Venmo|Zelle)\b/i);
  });

  it.each(NEXT_STEP_IDS)("%s: shows, never prescribes, and has no em dash, en dash or tilde", (step) => {
    const email = buildNextStepEmail(step, LINKS);
    const copy = words(email);
    expect(copy).not.toMatch(/you should|you need to|you must|don.t forget|reminder:|urgent|act now|last chance/i);
    for (const part of [email.subject, email.html, email.text]) expect(part).not.toMatch(/[\u2014\u2013\u007e]/);
    // never "Today": the main screen is Home
    expect(copy).not.toMatch(/\bToday\b/);
  });

  it.each(NEXT_STEP_IDS)("%s: two short lines, one button to Home, the sign-off, then settings and unsubscribe", (step) => {
    const email = buildNextStepEmail(step, LINKS);
    const lines = email.text.split("\n").filter((line) => line.trim() !== "");
    expect(lines).toEqual([
      `Hey, your next step is waiting on Home: ${TITLES[step]}.`,
      NEXT_STEP_EMAIL_COPY[step].line,
      "Open Cense: https://app.test/home?reminder=next_step",
      "Penny ;)",
      "You're getting this because next step emails are on.",
      "Reminder settings: https://app.test/settings/reminders",
      `Unsubscribe: ${LINKS.unsubscribeUrl}`,
    ]);
    expect(NEXT_STEP_EMAIL_COPY[step].line.length).toBeLessThanOrEqual(90);
    // exactly one button, and it opens Home
    const buttons = [...email.html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>\s*Open Cense\s*<\/a>/g)];
    expect(buttons.map((match) => match[1])).toEqual(["https://app.test/home?reminder=next_step"]);
  });

  it("is laid out exactly as a reminder email is: the same page around different words", () => {
    const next = buildNextStepEmail("your_goals", LINKS);
    const reminder = buildReminderEmail(
      { kind: "check_autopay", occurrence: "2026-11-12", cardId: null, cardName: "Card", creditLimitCents: null, autopayStatus: "off", paymentDueDay: 9 },
      LINKS,
    );
    // The page around the words (the head, the styles, the wrapper) is the
    // same markup once the title and the hidden preview line are blanked.
    const frame = (html: string) =>
      html
        .slice(0, html.indexOf("<p"))
        .replace(/<title>[^<]*<\/title>/, "<title></title>")
        .replace(/(<div style="display:none[^"]*">)[^<]*(<\/div>)/, "$1$2");
    expect(frame(next.html)).toBe(frame(reminder.html));
    expect(frame(next.html)).toContain("max-width:480px");
    expect(next.html).toContain("Penny ;)");
    expect(next.html).toContain(LINKS.unsubscribeUrl);
  });

  it("leaves out Cover the essentials first, and is capped small", () => {
    expect(NEXT_STEP_EMAIL_STEPS).toEqual(["link_bank", "check_budget", "turn_on_autopay", "start_emergency_fund", "find_a_card", "your_goals"]);
    expect(NEXT_STEP_EMAIL_STEPS).not.toContain("cover_essentials");
    expect(NEXT_STEP_EMAIL_LIMIT).toBe(10);
  });
});
