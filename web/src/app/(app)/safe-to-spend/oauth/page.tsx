import { OAuthReturnView } from "@/components/safe-to-spend/oauth-return-view";
import { requireStudent } from "@/lib/session";

export const metadata = { title: "Bank connection | CENSE", referrer: "no-referrer" as const };
export default async function BankOAuthPage() {
  const student = await requireStudent("/safe-to-spend/oauth");
  return <OAuthReturnView studentId={student.studentId} />;
}
