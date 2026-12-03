import Link from "next/link";
import { ROUTES } from "@/lib/routes";

export function BankUpdateNotice({ updatedAt }: { updatedAt?: string | null }) {
  if (!updatedAt) return null;
  return <aside role="status" className="rounded-card border border-hairline bg-light-blue/20 px-5 py-4 text-body-s text-navy">
    <p>Your bank has new activity. Refresh to update your numbers.</p>
    <Link href={ROUTES.accounts} className="inline-flex min-h-11 items-center font-semibold underline">Refresh bank data</Link>
  </aside>;
}
