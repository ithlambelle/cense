"use client";

import { useSearchParams } from "next/navigation";

import { PaymentReminderSetup } from "@/components/reminders/payment-reminder-setup";
import type { ReminderSetupSave } from "@/lib/api-client/reminder-setup";

const SAMPLE_ID = "00000000-0000-4000-8000-000000000001";

// The frame's sample answers (Figma 144:1822). Saving waits a moment and
// answers from here: nothing is sent to the API.
const ANSWERS: Record<"saves" | "fails", ReminderSetupSave> = {
  saves: { kind: "ok", emailed: true },
  fails: {
    kind: "failed",
    stage: "choices",
    message: "Your dates are saved, but your reminder choices are not. Something went wrong on our side. Please try again.",
  },
};

// The card's days from its bank (Figma N2, 821:8640), picked with &bank= so
// the page's list of screens stays as it is: "check" opens on Check your
// card's dates, "check-limit" adds the bank's limit (off in the app until the
// privacy policy names it), "offer" has typed days the bank disagrees with,
// "match" has saved days that are the bank's, and "empty" has no days at all.
const SAMPLE_CARD = { name: "Discover it Student Cash Back", art: "/cards/discover-it-student-cash-back.png", brand: "Discover" };
const FROM_BANK = { statementClosingDay: 18, paymentDueDay: 12, creditLimitCents: null };
const BANK_SAMPLES = {
  check: { saved: [null, null], bank: FROM_BANK, confirmed: false },
  "check-limit": { saved: [null, null], bank: { ...FROM_BANK, creditLimitCents: 50000 }, confirmed: false },
  offer: { saved: [14, 9], bank: FROM_BANK, confirmed: true },
  match: { saved: [18, 12], bank: FROM_BANK, confirmed: true },
  empty: { saved: [null, null], bank: null, confirmed: false },
} as const;

export function PaymentRemindersPreview({ outcome }: { outcome: keyof typeof ANSWERS }) {
  const picked = useSearchParams().get("bank") ?? "";
  const sample = Object.hasOwn(BANK_SAMPLES, picked) ? BANK_SAMPLES[picked as keyof typeof BANK_SAMPLES] : null;
  return (
    <PaymentReminderSetup
      applicationId={SAMPLE_ID}
      statementClosingDay={sample ? sample.saved[0] : 14}
      paymentDueDay={sample ? sample.saved[1] : 9}
      savedChoices={{ paymentDue: true, statementClosing: true }}
      email="you@bu.edu"
      save={() => new Promise((resolve) => setTimeout(() => resolve(ANSWERS[outcome]), 600))}
      doneHref="/dev/home?state=approved"
      bank={sample?.bank ?? null}
      confirmed={sample?.confirmed ?? true}
      card={SAMPLE_CARD}
    />
  );
}
