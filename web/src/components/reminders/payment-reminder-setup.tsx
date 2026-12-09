"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { CardArt } from "@/components/cards/card-art";
import { SetupHeading, SetupScreen, Spacer } from "@/components/setup/setup-parts";
import { AppHeader } from "@/components/ui/app-header";
import { BottomNav, NAV_LAYER } from "@/components/ui/bottom-nav";
import { Button, buttonVariants } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { ListRowText } from "@/components/ui/list-row";
import { Switch } from "@/components/ui/switch";
import { TextField } from "@/components/ui/text-field";
import { SENSITIVE, track } from "@/lib/analytics";
import {
  parseDay,
  saveReminderSetup,
  type CardDays,
  type ReminderChoices,
} from "@/lib/api-client/reminder-setup";
import { paymentRemindersPath, ROUTES, signInPath } from "@/lib/routes";
import {
  bankDayNote,
  bankLimitToShow,
  bankToCheck,
  checkIntro,
  checkRows,
  dayLine,
  startingDay,
  type BankCardDetails,
} from "@/lib/setup/bank-card-details";
import { useIsMounted } from "@/lib/use-is-mounted";
import { cn } from "@/lib/utils";

const DAY_ERROR = "Enter a day from 1 to 31.";
// Where the two days are (persona walk, Nov 25: "1 to 31" alone gave no help).
export const DAYS_HINT = "Find both days in your card’s app or on a statement.";
const DUE_HINT = "Find it in your card’s app or on a statement.";
// In an empty day field, the designers' words for the same two fields on
// "Set up your card" (Figma 371:11873): a day of the month, not a date. A
// student asked "Is it supposed to be a date or just the day?" (Nov 22).
export const DAY_PLACEHOLDER = "Day of the month, 1 to 31";

// The fields as drawn: white fill, off-white 1.5px edge, 20px corners, 16px
// sides and 14px top and bottom (Figma 144:1828). The padding is on the input,
// so a tap anywhere in the box focuses it.
const DAY_FIELD = "h-auto bg-white p-0";
const DAY_INPUT = "px-4 py-3.5 leading-[normal] text-navy";

type Props = {
  applicationId: string;
  // The card's saved days, or null before they are set.
  statementClosingDay: number | null;
  paymentDueDay: number | null;
  // The student's saved choices. They cover every card, not only this one.
  savedChoices: ReminderChoices;
  // False after the student unsubscribed; saving with a reminder on turns emails back on.
  emailsOn?: boolean;
  // This card gets the one first-statement email (a card the student just
  // got, with that email on): the screen says so.
  firstStatementEmail?: boolean;
  // The card's autopay is on: no due-date email goes out for it, so the
  // screen neither promises nor offers one.
  autopayOn?: boolean;
  email: string | null;
  // The back arrow: Home, or the card's page when opened from it.
  back?: { href: string; label: string };
  // Replaced in the dev preview, so it never calls the API.
  save?: typeof saveReminderSetup;
  // Where a finished save goes. Home, where the reminder star is now lit, or
  // the card's page it was opened from.
  doneHref?: string;
  // The card's days (and limit) as its linked bank gives them, read when the
  // screen opens and never stored; null when the bank has none, or it is not
  // clearly this card (lib/plaid/liabilities.ts).
  bank?: BankCardDetails | null;
  // The student has saved this card's reminders before. Until then, days from
  // the bank open on "Check your card's dates".
  confirmed?: boolean;
  // The card as the check screen draws it: its name, the issuer's art and its
  // brand from the catalog (both null for a card added by name).
  card?: { name: string; art: string | null; brand: string | null } | null;
  // The card's saved credit limit, so the bank's is only shown beside none or the same.
  creditLimitCents?: number | null;
};

// Payment reminders / due date setup (US-08, Figma 144:1822, change card C4):
// two days entered once, and two reminder emails, each 3 days ahead. A new
// card also gets one autopay check after its first statement; that email is
// switched on and off in Reminder settings, so here it is only named. The
// toggles are the student's, not the card's, and the screen says so
// (Reminders audit R-04, R-08).
//
// With the card's days from its linked bank (US-15 part 2): before the
// student has saved reminders, and unless they typed a different day, the
// screen opens on "Check your card's dates" (Figma N2, 821:8640), where one
// tap saves the bank's days. "Change a date" opens the fields, each starting
// on the student's day or else the bank's. Under a field, its day reads back
// as "Day 18 each month", with "from your bank" when it is the bank's; a
// different day from the bank is offered with one tap and never replaces what
// the student typed by itself.
export function PaymentReminderSetup({
  applicationId,
  statementClosingDay,
  paymentDueDay,
  savedChoices,
  emailsOn = true,
  firstStatementEmail = false,
  autopayOn = false,
  email,
  save = saveReminderSetup,
  back = { href: ROUTES.home, label: "Home" },
  doneHref = ROUTES.home,
  bank = null,
  confirmed = false,
  card = null,
  creditLimitCents = null,
}: Props) {
  const router = useRouter();
  const isMounted = useIsMounted();
  const bankClosing = bank?.statementClosingDay ?? null;
  const bankDue = bank?.paymentDueDay ?? null;
  const check = bankToCheck({ saved: { statementClosingDay, paymentDueDay }, bank, confirmed, choices: savedChoices });
  const [view, setView] = useState<"check" | "form">(check ? "check" : "form");
  const [closing, setClosing] = useState(startingDay(statementClosingDay, bankClosing));
  const [due, setDue] = useState(startingDay(paymentDueDay, bankDue));
  const [closingError, setClosingError] = useState<string | null>(null);
  const [dueError, setDueError] = useState<string | null>(null);
  const [choices, setChoices] = useState<ReminderChoices>(savedChoices);
  // What the server holds now, so a retry only resends choices still unsaved.
  const [baseline, setBaseline] = useState<ReminderChoices>(savedChoices);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // The confirmation email went out: said for a moment before leaving.
  const [emailed, setEmailed] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const closingDay = parseDay(closing);
    const dueDay = parseDay(due);
    setClosingError(closingDay === null ? DAY_ERROR : null);
    setDueError(dueDay === null ? DAY_ERROR : null);
    if (closingDay === null || dueDay === null) return;
    // New or changed days get a confirmation email; saving the same days
    // again, or only a toggle, does not.
    void run({ statementClosingDay: closingDay, paymentDueDay: dueDay }, closingDay !== statementClosingDay || dueDay !== paymentDueDay);
  }

  // "Looks right": the bank's two days, and its limit when the card has none.
  // The student is turning reminders on here, so the confirmation is sent
  // even when the days were already filled in from the bank.
  function confirmBankDays() {
    if (pending || !check) return;
    const limit = creditLimitCents === null ? bankLimitToShow(null, check.creditLimitCents) : null;
    void run({ statementClosingDay: check.statementClosingDay, paymentDueDay: check.paymentDueDay }, true, limit ?? undefined);
  }

  async function run(days: CardDays, confirm: boolean, limitCents?: number) {
    setPending(true);
    setError(null);
    const result = await save({ applicationId, days, creditLimitCents: limitCents, choices, savedChoices: baseline, emailsOn, confirm });
    // The student left while it saved: the answer must not move them again.
    if (!isMounted()) return;
    if (result.kind === "ok") {
      track("reminder_setup_saved", { payment_due: choices.paymentDue, statement_closing: choices.statementClosing });
      if (result.emailed) {
        setEmailed(true);
        await new Promise((resolve) => setTimeout(resolve, EMAILED_PAUSE_MS));
        if (!isMounted()) return;
      }
      // Stays pending while Home loads with the star lit. Replace, not push:
      // Back from Home goes where the student came from, not to this form (as
      // Mark result does).
      router.replace(doneHref);
      router.refresh();
      return;
    }
    setPending(false);
    if (result.kind === "signed-out") {
      router.replace(signInPath(paymentRemindersPath(applicationId)));
      return;
    }
    // Only the star failed, so the choices are saved.
    if (result.stage === "star") setBaseline(choices);
    setError(result.message);
  }

  const closingDay = parseDay(closing);
  const dueDay = parseDay(due);

  if (view === "check" && check) {
    return (
      <SetupScreen back={back}>
        <SetupHeading>Check your card’s dates</SetupHeading>
        <p className="text-body-m text-indigo-black">{checkIntro(card?.brand ?? null)}</p>
        {card ? (
          <div className="flex min-h-[60px] items-center gap-3">
            <CardArt src={card.art} sizes="56px" className="w-14" />
            <p className="min-w-0 text-body-m leading-[normal] font-semibold text-navy">{card.name}</p>
          </div>
        ) : null}
        {/* List row, Divider, no chevron (371:3199): the days and the limit
            are the student's, so replay masks them. */}
        <ul className={cn(SENSITIVE, "flex flex-col")}>
          {checkRows(check, creditLimitCents).map((row) => (
            <li key={row.title} className="flex items-center gap-3 border-b border-off-white py-3.5">
              <ListRowText title={row.title} subtitle={row.detail} />
            </li>
          ))}
        </ul>
        <Spacer />
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
        <p role="status" className="text-center text-body-s text-indigo-black empty:absolute">
          {emailed ? "We emailed you a confirmation." : ""}
        </p>
        {/* The frame's label is long: on a 320px phone it is set a size down so
            the chevron stays inside the button. */}
        <Button type="button" pending={pending} onClick={confirmBankDays} className="max-[343px]:text-[15px]">
          Looks right, turn on reminders
        </Button>
        {/* Button, Text (371:2838), 44px tall for the tap. */}
        <Button type="button" variant="secondary" className="w-auto self-start px-3" disabled={pending} onClick={() => setView("form")}>
          Change a date
        </Button>
      </SetupScreen>
    );
  }

  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <AppHeader backHref={back.href} backLabel={back.label} />
        {/* pt-2: the shared header is 8px taller than the frame's, so the
            heading still starts 96px from the top as drawn. */}
        <form method="post" onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4 px-6 pt-2 pb-6">
          <h1 className="font-heading text-h3 font-medium text-navy">Never miss a payment</h1>
          <p className="text-body-s text-indigo-black/70">{introLine(autopayOn, firstStatementEmail)}</p>

          <TextField
            label="Statement closes on day"
            hint={closingDay === null ? DAYS_HINT : dayLine(closingDay, closingDay === bankClosing)}
            inputMode="numeric"
            autoComplete="off"
            maxLength={2}
            placeholder={DAY_PLACEHOLDER}
            value={closing}
            onChange={(event) => setClosing(event.target.value)}
            error={closingError ?? undefined}
            disabled={pending}
            className={DAY_FIELD}
            inputClassName={DAY_INPUT}
          />
          {bankClosing !== null && bankDayNote(closing, bankClosing) === "offer" ? (
            <BankDayOffer day={bankClosing} field="statement closes" disabled={pending} onUse={() => (setClosing(String(bankClosing)), setClosingError(null))} />
          ) : null}
          <TextField
            label="Payment due on day"
            hint={dueDay === null ? (closingDay === null ? undefined : DUE_HINT) : dayLine(dueDay, dueDay === bankDue)}
            inputMode="numeric"
            autoComplete="off"
            maxLength={2}
            placeholder={DAY_PLACEHOLDER}
            value={due}
            onChange={(event) => setDue(event.target.value)}
            error={dueError ?? undefined}
            disabled={pending}
            className={DAY_FIELD}
            inputClassName={DAY_INPUT}
          />
          {bankDue !== null && bankDayNote(due, bankDue) === "offer" ? (
            <BankDayOffer day={bankDue} field="payment due" disabled={pending} onUse={() => (setDue(String(bankDue)), setDueError(null))} />
          ) : null}

          {autopayOn ? (
            // The due-date setting covers every card, so it is left as saved,
            // only not offered here.
            <p className="py-3 text-caption leading-[normal] text-indigo-black/65">Autopay is on, so no due-date email for this card.</p>
          ) : (
            <ReminderToggle
              title="3 days before the due date"
              detail={email ? `Email to ${email}` : "By email"}
              sensitive={email !== null}
              checked={choices.paymentDue}
              disabled={pending}
              onChange={(paymentDue) => setChoices((current) => ({ ...current, paymentDue }))}
            />
          )}
          <ReminderToggle
            title="3 days before the statement closes"
            detail="Pay it down for a lower reported balance"
            checked={choices.statementClosing}
            disabled={pending}
            onChange={(statementClosing) => setChoices((current) => ({ ...current, statementClosing }))}
          />
          {/* The toggle rows' detail style (144:1834). */}
          <p className="text-caption leading-[normal] text-indigo-black/65">Applies to all your cards.</p>

          <div className="flex-1" />
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          {/* Always in the page, so a screen reader hears the line when it appears;
              out of the layout while empty. */}
          <p role="status" className="text-center text-body-s text-indigo-black empty:absolute">
            {emailed ? "We emailed you a confirmation." : ""}
          </p>
          <Button
            type="submit"
            pending={pending}
            // The bottom bar hides while a field has focus and returns when it
            // loses it, which moves this bottom-pinned button. With a mouse,
            // pressing the button blurs the field first, so the release lands
            // where the button used to be and the click is lost. Keeping focus
            // in the field until the click lands avoids that. Touch and the
            // keyboard (Enter in a field) are unaffected.
            onMouseDown={(event) => event.preventDefault()}
          >
            Save reminders
          </Button>
          {/* Before any days are saved, a way on without them: nothing is
              saved and the star stays out, so it can be done later. Inert
              while a save is in flight: a double tap on Save could land on it
              when the error above the button clears and the button moves up,
              leaving before the save finished. */}
          {statementClosingDay === null && paymentDueDay === null ? (
            <Link
              href={doneHref}
              aria-disabled={pending || undefined}
              tabIndex={pending ? -1 : undefined}
              onClick={(event) => {
                if (pending) event.preventDefault();
              }}
              className={cn(buttonVariants({ variant: "link" }), pending && "pointer-events-none opacity-60")}
            >
              I don’t know yet
            </Link>
          ) : null}
        </form>
        <div className={NAV_LAYER}>
          <BottomNav />
        </div>
      </div>
    </div>
  );
}

// The bank's day beside a field holding a different one (or none): said, and
// taken with one tap. Nothing is saved until the student saves the screen.
function BankDayOffer({ day, field, disabled, onUse }: { day: number; field: string; disabled: boolean; onUse: () => void }) {
  return (
    <div className={cn(SENSITIVE, "-mt-3 flex items-center justify-between gap-3")}>
      <p className="text-body-s text-indigo-black">Your bank says day {day}.</p>
      {/* Button, Text (371:2838), 44px tall for the tap. */}
      <Button type="button" variant="secondary" className="w-auto px-3" disabled={disabled} aria-label={`Use day ${day}, ${field}`} onClick={onUse}>
        Use day {day}
      </Button>
    </div>
  );
}

// Long enough to read one short line before the screen moves on.
const EMAILED_PAUSE_MS = 1500;

function introLine(autopayOn: boolean, firstStatementEmail: boolean): string {
  if (autopayOn) return "We’ll email you before your statement closes.";
  return firstStatementEmail
    ? "We’ll email you before your statement closes and before your bill is due, plus one autopay check after your first statement."
    : "We’ll email you before your statement closes and before your bill is due.";
}

// One reminder row (Figma 144:1834): title and detail on the left, the
// toggle on the right, 12px above and below.
function ReminderToggle({
  title,
  detail,
  sensitive = false,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  detail: string;
  // The detail shows the student's email, so replay masks it.
  sensitive?: boolean;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-3 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p id={`${id}-title`} className="text-body-m leading-[normal] text-navy">
          {title}
        </p>
        <p id={`${id}-detail`} className={cn(sensitive && SENSITIVE, "text-caption leading-[normal] break-words text-indigo-black/65")}>
          {detail}
        </p>
      </div>
      <Switch
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onChange(next)}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-detail`}
      />
    </div>
  );
}
