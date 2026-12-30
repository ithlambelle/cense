"use client";

// Created with Claude Code (2026-12-23). The payments behind "Spent so far",
// and the place a student says one wasn't really spending (US-14; Ben, Dec 23:
// it "will probably have to be a manual input by the user, so it needs to be
// smooth"). Tap a payment, tick the deposit that paid it back (or type what
// came back, or say it wasn't spending at all), and it moves to Not counted
// with Undo, while safe to spend at the top changes. A deposit for the exact
// amount soon after is ticked already, so most paybacks are two taps.
// Every number is the server's, answered with each save.
import ChevronLeft from "@gravity-ui/icons/ChevronLeft";
import ChevronRight from "@gravity-ui/icons/ChevronRight";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { minusMoney } from "@/components/safe-to-spend/parts";
import { shortDate } from "@/components/your-money/line-transactions-sheet";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { Sheet } from "@/components/ui/sheet";
import { TextField } from "@/components/ui/text-field";
import { SENSITIVE, track } from "@/lib/analytics";
import { typedAmount } from "@/lib/amount-field";
import { loadSpending, saveCorrection, undoCorrection, type SpendingData } from "@/lib/api-client/spending";
import { parseDollarsToCents } from "@/lib/budget/amount";
import { monthName } from "@/lib/budget/lines";
import { likelyPayback, paybacksFor } from "@/lib/budget/payback";
import { countsAgain, invalidPart, leaveOut, leftOutLine, leftOutStatus, overLine, SPENDING_COPY, spentInTitle, undoLabel } from "@/lib/budget/spending-copy";
import { moneyAmount } from "@/lib/money";
import { ROUTES, signInPath } from "@/lib/routes";
import { cn } from "@/lib/utils";

type Item = SpendingData["counted"][number];

const QUIET = "text-[13px] leading-[18px] text-indigo-black/70";
const signed = (cents: number) => (cents < 0 ? minusMoney(cents) : moneyAmount(cents));
// How many deposits show before Show more, and the most the server takes.
const OFFERED = 4;
const MOST_DEPOSITS = 10;

export function SpendingSheet({ open, month, onClose }: { open: boolean; month: string; onClose: () => void }) {
  const router = useRouter();
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  });
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<SpendingData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Item | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Said by screen readers after a save or an undo.
  const [status, setStatus] = useState("");
  // The payment to put focus back on when the list returns.
  const returnTo = useRef<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  // Counts saves starting and ending, so a list asked for before one never replaces its answer.
  const saves = useRef(0);
  const saving = useRef(false);
  // Always on the sheet. Focus rests here while the list and a payment trade
  // places: a focused button that is removed hands focus to the dialog, which
  // sometimes took it back after it was already on the right row (Dec 23).
  const resting = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    const asked = saves.current;
    void loadSpending(month).then((result) => {
      if (!current || saves.current !== asked) return;
      if (result.kind === "signed-out") return routerRef.current.replace(signInPath(ROUTES.safeToSpend));
      if (result.kind === "failed") return setLoadError(result.message);
      setLoadError(null);
      setData(result.data);
    });
    return () => {
      current = false;
    };
  }, [open, month, attempt]);

  useEffect(() => {
    if (picked !== null || returnTo.current === null) return;
    list.current?.querySelector<HTMLElement>(`[data-payment="${returnTo.current}"]`)?.focus();
    returnTo.current = null;
  }, [picked, data]);

  function close() {
    onClose();
    setPicked(null);
    setError(null);
    setStatus("");
  }

  function backToList(key: string) {
    // Not mid-save: its answer belongs to this payment.
    if (saving.current) return;
    returnTo.current = key;
    resting.current?.focus();
    setError(null);
    setPicked(null);
  }

  async function run(key: string, request: () => ReturnType<typeof saveCorrection>, done: () => void) {
    if (busy !== null) return;
    saves.current += 1;
    setBusy(key);
    setError(null);
    setStatus("");
    saving.current = true;
    const result = await request();
    saving.current = false;
    // Again: a list asked for while it saved may be older than its answer.
    saves.current += 1;
    setBusy(null);
    if (result.kind === "signed-out") return router.replace(signInPath(ROUTES.safeToSpend));
    if (result.kind === "failed") return setError(result.message);
    setData(result.data);
    done();
    backToList(key);
    // The number behind the sheet, and This month's lines, follow.
    router.refresh();
  }

  const save = (item: Item, what: Parameters<typeof saveCorrection>[2], how: "paid_back" | "typed" | "not_spending", cents: number) =>
    run(item.key, () => saveCorrection(month, item.key, what), () => {
      setStatus(leftOutStatus(cents));
      track("spending_corrected", { how });
    });
  const undo = (item: Item) =>
    run(item.key, () => undoCorrection(month, item.key), () => {
      setStatus(countsAgain(item.name));
      track("spending_corrected", { how: "undo" });
    });

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title={picked ? picked.name : spentInTitle(monthName(month))}
      titleClassName={cn("text-h4 font-semibold [overflow-wrap:anywhere]", picked && SENSITIVE)}
    >
      <p ref={resting} tabIndex={-1} role="status" className="sr-only">
        {status}
      </p>
      {picked && data ? (
        <Correct key={picked.key} item={picked} moneyIn={data.moneyIn} pending={busy !== null} error={error} onBack={() => backToList(picked.key)} onSave={(...args) => void save(picked, ...args)} onUndo={() => void undo(picked)} />
      ) : loadError !== null ? (
        <>
          <ErrorMessage>{loadError}</ErrorMessage>
          <Button type="button" variant="secondary" className="h-11 w-auto self-start px-3" onClick={() => { setLoadError(null); setAttempt((count) => count + 1); }}>
            {SPENDING_COPY.tryAgain}
          </Button>
        </>
      ) : data === null || data.month !== month ? (
        <ul aria-busy="true" aria-hidden="true" className="flex flex-col gap-2">
          {[0, 1, 2, 3].map((row) => (
            <li key={row} className="h-11 rounded-[12px] bg-off-white motion-safe:animate-pulse" />
          ))}
        </ul>
      ) : (
        <div ref={list} className="flex flex-col gap-4">
          {data.dailyCents !== null ? (
            <div className="flex items-baseline justify-between gap-3 rounded-button bg-navy px-4 py-3 text-white">
              <span className="flex min-w-0 flex-col">
                <span className="text-body-s font-semibold">{SPENDING_COPY.safeToSpend}</span>
                {data.leftCents !== null && data.leftCents < 0 ? (
                  <span className={cn(SENSITIVE, "text-[13px] leading-[18px] text-white/75")}>{overLine(-data.leftCents)}</span>
                ) : null}
              </span>
              {/* Drawn again when it changes, so the eye catches it. */}
              <span key={data.dailyCents} className={cn(SENSITIVE, "font-number text-[20px] leading-7 font-bold whitespace-nowrap text-light-blue motion-safe:animate-pop")}>
                {moneyAmount(data.dailyCents)} <span className="text-body-s">a day</span>
              </span>
            </div>
          ) : null}
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          {data.counted.length === 0 ? (
            <p className="text-body-m text-indigo-black/70">{SPENDING_COPY.none}</p>
          ) : (
            <div className="flex flex-col gap-1">
              {data.available ? <p className={QUIET}>{SPENDING_COPY.intro}</p> : null}
              <ul aria-label={spentInTitle(monthName(month))} className="flex flex-col">
                {data.counted.map((item) => (
                  <CountedRow key={item.key} item={item} onPick={data.available && (item.corrected || item.amountCents > item.refundedCents) ? () => { if (saving.current) return; resting.current?.focus(); setError(null); setPicked(item); } : undefined} />
                ))}
                {data.refundsOverCents > 0 ? (
                  <li className="flex min-h-12 items-center gap-3 py-2 pr-[22px] text-body-m text-indigo-black/70">
                    <span className="min-w-0 flex-1">{SPENDING_COPY.refundsOver}</span>
                    <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>+{moneyAmount(data.refundsOverCents)}</span>
                  </li>
                ) : null}
                <li className="flex items-center gap-3 border-t border-hairline py-3 pr-[22px] text-body-m font-semibold text-indigo-black">
                  <span className="min-w-0 flex-1">{data.dailyCents !== null ? SPENDING_COPY.spentSoFar : SPENDING_COPY.total}</span>
                  <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>{moneyAmount(data.totalCents)}</span>
                </li>
              </ul>
            </div>
          )}
          {data.notCounted.length > 0 ? (
            <section aria-labelledby="not-counted" className="flex flex-col">
              <h3 id="not-counted" className="text-body-m font-semibold text-navy">
                {SPENDING_COPY.notCounted}
              </h3>
              <ul aria-labelledby="not-counted" className="flex flex-col">
                {data.notCounted.map((item) => (
                  <li key={item.key} className="flex min-h-12 items-center gap-3 border-b border-off-white py-1 text-body-m text-indigo-black/70">
                    <span className="w-12 shrink-0 text-[13px] leading-[18px] tabular-nums">{shortDate(item.postedOn)}</span>
                    <span className={cn(SENSITIVE, "flex min-w-0 flex-1 flex-col")}>
                      <span className="line-clamp-2 [overflow-wrap:anywhere]">{item.name}</span>
                      {item.leftOutCents + item.refundedCents < item.amountCents ? <span className={QUIET}>{leftOutLine(item.leftOutCents)}, {SPENDING_COPY.restIsBill}</span> : null}
                    </span>
                    <s className={cn(SENSITIVE, "shrink-0 tabular-nums")}>{moneyAmount(item.leftOutCents)}</s>
                    <button
                      type="button"
                      data-payment={item.key}
                      aria-label={undoLabel(item.name, item.leftOutCents)}
                      aria-disabled={busy !== null || undefined}
                      onClick={() => void undo(item)}
                      className={cn("-mr-2 flex min-h-11 shrink-0 items-center rounded-sm px-2 text-body-s font-semibold text-violet hover:text-violet-hover focus-visible:outline-2 focus-visible:outline-ring", busy === item.key && "opacity-50")}
                    >
                      {SPENDING_COPY.undo}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {data.hasBills ? <p className={QUIET}>{SPENDING_COPY.bills}</p> : null}
        </div>
      )}
    </Sheet>
  );
}

// One payment that counts. What was partly left out shows what still does,
// with the full amount struck through beside it.
function CountedRow({ item, onPick }: { item: Item; onPick?: () => void }) {
  const inside = (
    <>
      <span className="w-12 shrink-0 text-[13px] leading-[18px] text-indigo-black/70 tabular-nums">{shortDate(item.postedOn)}</span>
      <span className={cn(SENSITIVE, "flex min-w-0 flex-1 flex-col")}>
        <span className="line-clamp-2 [overflow-wrap:anywhere]">{item.name}</span>
        {item.leftOutCents > 0 ? <span className={QUIET}>{leftOutLine(item.leftOutCents)}</span> : null}
        {item.amountCents > 0 && item.refundedCents === item.amountCents ? <span className={QUIET}>{SPENDING_COPY.refunded}</span> : null}
      </span>
      <span className={cn(SENSITIVE, "flex shrink-0 flex-col items-end tabular-nums")}>
        <span>{signed(item.amountCents - item.leftOutCents)}</span>
        {item.leftOutCents > 0 ? <s className={QUIET}>{moneyAmount(item.amountCents)}</s> : null}
      </span>
    </>
  );
  const row = "flex min-h-12 w-full items-center gap-3 py-2 text-left text-body-m text-indigo-black";
  return (
    <li className="border-b border-off-white">
      {onPick ? (
        <button type="button" data-payment={item.key} onClick={onPick} className={cn(row, "rounded-sm hover:bg-off-white/60 focus-visible:outline-2 focus-visible:outline-ring")}>
          {inside}
          <ChevronRight aria-hidden="true" width={14} height={14} className="-ml-1 shrink-0 text-violet" />
        </button>
      ) : (
        <div className={cn(row, "pr-[22px]")}>{inside}</div>
      )}
    </li>
  );
}

function Correct({
  item,
  moneyIn,
  pending,
  error,
  onBack,
  onSave,
  onUndo,
}: {
  item: Item;
  moneyIn: SpendingData["moneyIn"];
  pending: boolean;
  error: string | null;
  onBack: () => void;
  onSave: (what: Parameters<typeof saveCorrection>[2], how: "paid_back" | "typed" | "not_spending", cents: number) => void;
  onUndo: () => void;
}) {
  // The most that can be left out: what a refund has not already taken off.
  const most = item.amountCents - item.refundedCents;
  const near = paybacksFor(item, moneyIn);
  const [all, setAll] = useState(false);
  const offered = all ? near : near.slice(0, OFFERED);
  const likely = item.corrected ? null : likelyPayback(item, moneyIn);
  const [ticked, setTicked] = useState<string[]>(likely ? [likely.key] : []);
  const [typed, setTyped] = useState("");
  const [invalid, setInvalid] = useState(false);
  // Which of the two buttons was pressed, so only that one shows it is saving.
  const [transfer, setTransfer] = useState(false);
  const transferHint = useId();
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    back.current?.focus();
  }, []);

  const tickedCents = offered.filter((row) => ticked.includes(row.key)).reduce((sum, row) => sum + row.amountCents, 0);
  const typedCents = typed.trim() === "" ? null : parseDollarsToCents(typed);
  const cents = Math.min(most, typed.trim() === "" ? tickedCents : (typedCents ?? 0));

  function submit() {
    setTransfer(false);
    if (typed.trim() !== "") {
      if (typedCents === null || typedCents < 1 || typedCents > most) return setInvalid(true);
      return onSave({ leftOutCents: typedCents }, "typed", typedCents);
    }
    if (ticked.length > 0) onSave({ paidBackBy: ticked }, "paid_back", cents);
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) submit();
      }}
    >
      <div className="-mt-3 flex items-center justify-between gap-3">
        {/* On the left: under the X, a tap that lands low went back instead of closing (Dec 30). */}
        <button ref={back} type="button" aria-disabled={pending || undefined} onClick={onBack} className="-ml-1 flex min-h-11 shrink-0 items-center gap-1 rounded-sm px-1 text-body-s font-semibold text-violet hover:text-violet-hover focus-visible:outline-2 focus-visible:outline-ring">
          <ChevronLeft aria-hidden="true" width={14} height={14} />
          {SPENDING_COPY.back}
        </button>
        <p className="text-body-m text-indigo-black/70">
          <span className={cn(SENSITIVE, "tabular-nums")}>{moneyAmount(item.amountCents)}</span> on {shortDate(item.postedOn)}
        </p>
      </div>

      {item.corrected ? (
        <>
          <p className="text-body-m text-indigo-black">
            <span className={SENSITIVE}>{item.leftOutCents > 0 ? leftOutLine(item.leftOutCents) : SPENDING_COPY.refunded}</span>
          </p>
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          <Button type="button" chevron={false} pending={pending} onClick={onUndo}>
            {SPENDING_COPY.undo}
          </Button>
        </>
      ) : (
        <>
          {offered.length > 0 ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="pb-2 text-body-m font-semibold text-navy">{SPENDING_COPY.paidBack}</legend>
              {offered.map((row) => {
                const on = typed.trim() === "" && ticked.includes(row.key);
                return (
                  <label
                    key={row.key}
                    className={cn(
                      "flex min-h-14 cursor-pointer items-center gap-3 rounded-button px-4 py-2 text-body-m motion-safe:transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring forced-colors:border",
                      on ? "bg-violet font-medium text-white" : "bg-off-white text-indigo-black hover:bg-off-white-hover",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!on && ticked.length >= MOST_DEPOSITS}
                      onChange={() => {
                        setTyped("");
                        setInvalid(false);
                        setTicked(on ? ticked.filter((key) => key !== row.key) : [...ticked, row.key]);
                      }}
                      className="sr-only"
                    />
                    <span className="w-12 shrink-0 text-[13px] leading-[18px] tabular-nums">{shortDate(row.postedOn)}</span>
                    <span className={cn(SENSITIVE, "line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]")}>{row.name}</span>
                    <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>+{moneyAmount(row.amountCents)}</span>
                  </label>
                );
              })}
              {near.length > offered.length ? (
                <button type="button" onClick={() => setAll(true)} className="min-h-11 self-start rounded-sm px-1 text-body-s font-semibold text-violet hover:text-violet-hover focus-visible:outline-2 focus-visible:outline-ring">
                  {SPENDING_COPY.more}
                </button>
              ) : null}
            </fieldset>
          ) : null}
          <TextField
            label={offered.length > 0 ? SPENDING_COPY.amountLabelOther : SPENDING_COPY.amountLabel}
            hint={offered.length > 0 ? SPENDING_COPY.amountHint : undefined}
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            placeholder="$0"
            inputClassName={SENSITIVE}
            value={typed}
            error={invalid ? invalidPart(most) : undefined}
            onChange={(event) => {
              setTyped(typedAmount(event));
              setInvalid(false);
            }}
          />
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          <Button type="submit" chevron={false} pending={pending && !transfer} disabled={pending || (cents === 0 && typed.trim() === "")}>
            {leaveOut(cents)}
          </Button>
          <div className="flex flex-col items-center gap-2">
            <Button
              type="button"
              variant="outline"
              aria-describedby={transferHint}
              pending={pending && transfer}
              disabled={pending}
              onClick={() => {
                setTransfer(true);
                onSave({ leftOutCents: most }, "not_spending", most);
              }}
            >
              {SPENDING_COPY.transfer}
            </Button>
            <p id={transferHint} className={QUIET}>
              {SPENDING_COPY.transferHint}
            </p>
          </div>
        </>
      )}
    </form>
  );
}
