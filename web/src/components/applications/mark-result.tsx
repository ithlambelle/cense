"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { AppHeader } from "@/components/ui/app-header";
import { BottomNav } from "@/components/ui/bottom-nav";
import { Button } from "@/components/ui/button";
import { legacyCard } from "@/components/legacy/answer-card";
import { ChoiceCard } from "@/components/ui/choice-card";
import { ErrorMessage } from "@/components/ui/error-message";
import { TextField } from "@/components/ui/text-field";
import { SENSITIVE, track } from "@/lib/analytics";
import { apiRequest, failureMessage, isUnauthorized } from "@/lib/api-client/client";
import type { Application } from "@/lib/api/application";
import { centsToInput, dollarsToCents } from "@/lib/money";
import { applicationPath, celebratePath, deniedPath, ROUTES, signInPath, waitingPath, type ApplicationOrigin } from "@/lib/routes";
import { useIsMounted } from "@/lib/use-is-mounted";
import { cn } from "@/lib/utils";

type Choice = "approved" | "denied" | "waiting";

const CHOICES: { id: Choice; label: string }[] = [
  { id: "approved", label: "I was approved" },
  { id: "denied", label: "I was denied" },
  { id: "waiting", label: "I haven’t heard yet" },
];

// The largest limit accepted, in whole dollars. Well above student card limits;
// it only catches typing mistakes such as an extra zero run.
const MAX_LIMIT_DOLLARS = 100_000;

// Parses "$1,500", "1500" or "500.00" to cents. Null for empty; undefined when
// it is not a limit (bad comma grouping, more than 2 decimals, under $1, too large).
export function limitToCents(value: string): number | null | undefined {
  if (/^\s*\$?\s*$/.test(value)) return null;
  return dollarsToCents(value, { minCents: 100, maxCents: MAX_LIMIT_DOLLARS * 100 }) ?? undefined;
}

// Mark what the issuer decided for one tracked card (S18), from the Updates
// card's Approved / Denied choice (Figma 416:409) and Home's "I was denied".
// "I haven't heard yet" saves nothing: there is no such status (plan P-3).
// `back` is where the back arrow goes: Home, or the card's page it was opened
// from (`from` "card"), which "I haven't heard yet" passes on to the waiting screen.
// `initialChoice` starts an answer picked: the "Heard back yet?" email's
// buttons. The student still confirms it here. Only while the card is still
// applied: an old email must not open a decided card on "mark as denied".
export function MarkResult({
  application,
  back = { href: ROUTES.home, label: "Home" },
  from,
  initialChoice = null,
}: {
  application: Application;
  back?: { href: string; label: string };
  from?: ApplicationOrigin;
  initialChoice?: "approved" | "denied" | null;
}) {
  const router = useRouter();
  const isMounted = useIsMounted();
  const savedChoice = application.status === "approved" ? "approved" : null;
  const [choice, setChoice] = useState<Choice | null>(application.status === "applied" ? initialChoice : savedChoice);
  // Starts from the saved limit, so marking an approved card again never erases it.
  const [limit, setLimit] = useState(centsToInput(application.creditLimitCents));
  const [limitError, setLimitError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(status: "approved" | "rejected", creditLimitCents: number | null) {
    setPending(true);
    setError(null);
    const result = await apiRequest("patch", "/applications/{id}", {
      pathParams: { id: application.id },
      body: { status, creditLimitCents },
    });
    // The student left while it saved: the answer must not move them again.
    if (!isMounted()) return;
    if (!result.ok) {
      setPending(false);
      if (isUnauthorized(result)) {
        router.replace(signInPath(applicationPath(application.id)));
        return;
      }
      setError(failureMessage(result));
      return;
    }
    // The outcome only, never the credit limit.
    track("outcome_reported", { outcome: status === "approved" ? "approved" : "denied", source: "mark_result" });
    // Stays pending while the next screen loads. A new approval is celebrated
    // once on Home (Flow 1 step 2); saving an approved card again, such as to
    // fix its limit, goes Home without it.
    let next: string = ROUTES.home;
    if (status === "rejected") next = deniedPath("options", application.id);
    else if (application.status !== "approved") next = celebratePath(application.id);
    // Replace, not push: Back from where this lands goes to where the student
    // came from, never to this form again for a card that is already decided.
    router.replace(next);
    router.refresh();
  }

  function choose(next: Choice) {
    setError(null);
    if (next === "waiting") {
      track("outcome_reported", { outcome: "pending", source: "mark_result" });
      router.replace(waitingPath(application.id, from));
      return;
    }
    setChoice(next);
  }

  function submitApproved(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const cents = limitToCents(limit);
    if (cents === undefined) {
      setLimitError("Enter the limit in dollars, like 500 or 1,500.");
      return;
    }
    setLimitError(null);
    void save("approved", cents);
  }

  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <AppHeader backHref={back.href} backLabel={back.label} />
        <main className="stagger flex flex-1 flex-col gap-4 px-6 pt-4 pb-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-heading text-h2 font-medium text-navy">What did the issuer decide?</h1>
            <p className="text-body-m text-indigo-black">{application.cardName}</p>
          </div>

          <div role="group" aria-label="What the issuer decided" className="flex flex-col gap-4">
            {CHOICES.map((option) => (
              <ChoiceCard
                key={option.id}
                state={choice === option.id ? "selected" : "default"}
                aria-pressed={choice === option.id}
                disabled={pending}
                onClick={() => choose(option.id)}
                legacyClassName={legacyCard.markResult}
              >
                {option.label}
              </ChoiceCard>
            ))}
          </div>

          {choice === "approved" ? (
            <form method="post" onSubmit={submitApproved} className={cn(SENSITIVE, "flex flex-col gap-4")} noValidate>
              <TextField
                label="Credit limit (optional)"
                hint="Find it in the approval email or the issuer’s app. Leave it blank if you don’t know yet."
                inputMode="numeric"
                autoComplete="off"
                placeholder="$500"
                value={limit}
                onChange={(event) => setLimit(event.target.value)}
                error={limitError ?? undefined}
                disabled={pending}
              />
              <Button type="submit" pending={pending}>
                Save
              </Button>
            </form>
          ) : null}

          {choice === "denied" ? (
            <div className="flex flex-col gap-3 rounded-card border border-hairline p-5">
              <p className="text-body-m text-navy">Mark {application.cardName} as denied?</p>
              <p className="text-body-s text-indigo-black">We’ll then show you calm next steps for a denial.</p>
              <Button pending={pending} onClick={() => void save("rejected", null)}>
                Yes, mark as denied
              </Button>
            </div>
          ) : null}

          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
        </main>
        <div className="sticky bottom-0">
          <BottomNav />
        </div>
      </div>
    </div>
  );
}
