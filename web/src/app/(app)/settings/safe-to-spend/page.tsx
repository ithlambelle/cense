import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { CountedAccountsView } from "@/components/account/counted-accounts-view";
import { plaidConfig } from "@/lib/plaid/config";
import { loadSafeToSpend } from "@/lib/plaid/store";
import { ROUTES } from "@/lib/routes";
import { requireStudent } from "@/lib/session";

export const metadata: Metadata = { title: "Safe to spend | CENSE" };

// Created with Claude Code (2026-12-04). Which accounts count in safe to
// spend (Ben, Dec 4), read on the server so the boxes never flash their
// defaults. Profile shows the row once a bank is linked; with none, the
// consent screen.
export default async function CountedAccountsPage() {
  const student = await requireStudent(ROUTES.countedAccounts);
  if (!plaidConfig()) notFound();
  const loaded = await loadSafeToSpend(student);
  if (!loaded.ok) throw new Error("Could not read the student's bank link.");
  if (!loaded.value) redirect(ROUTES.safeToSpendConnect);
  return <CountedAccountsView data={loaded.value} />;
}
