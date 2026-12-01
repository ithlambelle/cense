"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { SENSITIVE } from "@/lib/analytics";
import { incomeChoice } from "@/lib/quiz/income-entry";
export function IncomeEntry({ onChoose, pending }: { onChoose: (id: string) => void; pending: boolean }) {
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string>();
  return <details className="rounded-card border border-hairline p-4">
    <summary className="min-h-11 cursor-pointer content-center font-medium">Enter a yearly amount instead</summary>
    <form className="flex flex-col gap-3" noValidate onSubmit={event => {
      event.preventDefault(); const id = incomeChoice(amount);
      if (!id) { setError("Enter a yearly amount from $0 to $1,000,000, using dollars and cents."); return; }
      onChoose(id);
    }}>
      <div className={SENSITIVE}><TextField label="Yearly income before taxes" inputMode="decimal" autoComplete="off" value={amount}
        onChange={event => { setAmount(event.target.value); setError(undefined); }} error={error} disabled={pending} /></div>
      <p className="text-body-s">We convert this to the same income range as the choices above. Only that range is saved; this exact amount is not saved.</p>
      <Button type="submit" disabled={pending}>Use this income range</Button>
    </form>
  </details>;
}
