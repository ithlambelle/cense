"use client";

// Created with Claude Code (2026-12-04). Safe to spend (Settings, Ben, Dec 4):
// every linked account at every bank, each with "Count this account in safe
// to spend". Built from Reminder settings' parts (Figma 222:2344): one white
// card per bank with off-white edges, and each choice saves as it is ticked,
// with no Save button. No Figma frame yet. A card is not a choice: its balance
// owed is always subtracted, so it shows as a fixed line.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { AppHeader } from "@/components/ui/app-header";
import { ErrorMessage } from "@/components/ui/error-message";
import { SENSITIVE } from "@/lib/analytics";
import { refreshBank, saveAccountCounted, type SafeToSpendData } from "@/lib/api-client/safe-to-spend";
import { moneyAmount } from "@/lib/money";
import { ROUTES, signInPath } from "@/lib/routes";
import { cn } from "@/lib/utils";

type Account = SafeToSpendData["accounts"][number];

export const COUNT_LABEL = "Count this account in safe to spend";

// "Checking ending in 0000", as Today names a card.
function accountName(account: Pick<Account, "name" | "mask">): string {
  return account.mask ? `${account.name} ending in ${account.mask}` : account.name;
}

type Props = {
  data: SafeToSpendData;
  // Replaced in tests, so they never call the API.
  save?: typeof saveAccountCounted;
  refresh?: typeof refreshBank;
};

export function CountedAccountsView({ data, save = saveAccountCounted, refresh = refreshBank }: Props) {
  const router = useRouter();
  // The ticks come from data, which router.refresh() replaces while this
  // screen keeps its state. Only the student's changes that data does not
  // have yet are kept here, by account id: in flight, or saved and waiting
  // for the refresh. New data drops every change no longer in flight.
  const [changes, setChanges] = useState<Record<string, boolean>>({});
  // Accounts whose save is in flight; each is locked until its answer arrives.
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const [seen, setSeen] = useState(data);
  if (seen !== data) {
    setSeen(data);
    setChanges((current) => Object.fromEntries(Object.entries(current).filter(([accountId]) => saving.has(accountId))));
  }
  const [error, setError] = useState<string | null>(null);
  // An account read before Dec 4 has no Plaid id, so its box cannot be
  // changed until the bank is read again: read it now, once, rather than
  // leave a box that does nothing.
  const unread = data.accounts.some((account) => account.kind !== "card" && !account.accountId);
  const [reading, setReading] = useState(unread);
  // The read failed, so those boxes stay locked: say where to fix it.
  const [readFailed, setReadFailed] = useState(false);
  // Once per visit, however often the screen draws again.
  const started = useRef(false);
  useEffect(() => {
    if (!unread || started.current) return;
    started.current = true;
    void refresh().then((result) => {
      setReading(false);
      if (result.kind === "ok") router.refresh();
      else if (result.kind === "signed-out") router.replace(signInPath(ROUTES.countedAccounts));
      else setReadFailed(true);
    });
  }, [unread, refresh, router]);

  function setPending(accountId: string, pending: boolean) {
    setSaving((current) => {
      const next = new Set(current);
      if (pending) next.add(accountId);
      else next.delete(accountId);
      return next;
    });
  }

  // Ticks at once and unticks again if the save fails.
  async function change(accountId: string, value: boolean) {
    if (saving.has(accountId)) return;
    setError(null);
    setChanges((current) => ({ ...current, [accountId]: value }));
    setPending(accountId, true);
    const result = await save(accountId, value);
    setPending(accountId, false);
    if (result.kind === "ok") {
      // Home and Your money read safe to spend on the server: refresh so Back
      // never shows the number from before. The refresh brings this tick too.
      router.refresh();
      return;
    }
    setChanges((current) => {
      const next = { ...current };
      delete next[accountId];
      return next;
    });
    if (result.kind === "signed-out") router.replace(signInPath(ROUTES.countedAccounts));
    else setError(result.message);
  }

  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <AppHeader backHref={ROUTES.settings} backLabel="Your account" />
        <main className="flex flex-1 flex-col gap-4 px-6 pt-2 pb-6">
          <h1 className="font-heading text-h3 font-medium text-navy">Safe to spend</h1>
          {data.banks.map((bank) => {
            const accounts = data.accounts.filter((account) => account.bankId === bank.id);
            return (
              <section key={bank.id} aria-label={bank.institutionName} className="flex flex-col gap-2">
                <h2 className={cn("text-body-m font-semibold text-navy", SENSITIVE)}>{bank.institutionName}</h2>
                {accounts.length === 0 ? (
                  <p className="text-body-s text-indigo-black/75">No accounts read yet. Refresh it in Accounts.</p>
                ) : (
                  <ul className="flex flex-col rounded-card border-[1.5px] border-off-white bg-white px-5 py-1">
                    {accounts.map((account, index) => (
                      <li key={account.accountId ?? `${bank.id}-${index}`} className={index > 0 ? "border-t-[1.5px] border-off-white" : undefined}>
                        <AccountRow
                          account={account}
                          checked={(account.accountId ? changes[account.accountId] : undefined) ?? Boolean(account.counted)}
                          disabled={!account.accountId || saving.has(account.accountId)}
                          onChange={(value) => account.accountId && change(account.accountId, value)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
          {reading ? (
            <p role="status" className="text-body-s text-indigo-black/75">
              Reading your accounts…
            </p>
          ) : null}
          {readFailed ? (
            <ErrorMessage>
              Couldn’t read your bank.{" "}
              <Link href={ROUTES.accounts} className="font-semibold text-violet underline underline-offset-2">
                Fix it in Accounts.
              </Link>
            </ErrorMessage>
          ) : null}
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
        </main>
      </div>
    </div>
  );
}

// The account's name and last digits with its balance (16/24 navy and 14/20
// at 75%, as Reminder settings' toggle row), then the choice under it. A
// card's line says it is always subtracted. An account read before Dec 4 has
// no Plaid id yet, so its box waits for the next refresh.
function AccountRow({
  account,
  checked,
  disabled,
  onChange,
}: {
  account: Account;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  const card = account.kind === "card";
  return (
    <div className="flex flex-col gap-2 py-3.5">
      <div className={cn("flex items-baseline justify-between gap-3", SENSITIVE)}>
        <p id={`${id}-name`} className="min-w-0 text-body-m break-words text-navy">
          {accountName(account)}
        </p>
        <p className="shrink-0 text-body-m text-navy tabular-nums">{card ? `${moneyAmount(Math.max(0, account.balanceCents))} owed` : moneyAmount(account.balanceCents)}</p>
      </div>
      {card ? (
        <p className="text-body-s text-indigo-black/75">Always subtracted</p>
      ) : (
        // The whole line is the tap target, at least 44px tall.
        <label htmlFor={`${id}-count`} className={cn("-my-1.5 flex min-h-11 items-center gap-3", disabled ? "cursor-default" : "cursor-pointer")}>
          <input
            id={`${id}-count`}
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={(event) => onChange(event.target.checked)}
            className="size-5 shrink-0 cursor-[inherit] accent-violet focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
          <span className="text-body-s text-indigo-black">
            {COUNT_LABEL}
            {/* The account in the box's name, so a screen reader's list of
                boxes or voice control can tell ten banks' boxes apart. */}
            <span className={cn("sr-only", SENSITIVE)}>, {accountName(account)}</span>
          </span>
        </label>
      )}
    </div>
  );
}
