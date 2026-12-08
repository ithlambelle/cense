import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { apiError, parseJson, validationError } from "@/lib/api/errors";
import { bankChoiceSchema } from "@/lib/api/safe-to-spend";
import { createLinkToken } from "@/lib/plaid/client";
import { plaidConfig } from "@/lib/plaid/config";
import { linkAccess } from "@/lib/plaid/pilot";
import { alreadyLinked, bankLimit, bankUnreachable, itemBudgetFull, MAX_BANKS, NO_STORE, notLinked, pilotOnly, relinkNeeded, safeToSpendOff } from "@/lib/plaid/responses";
import { linkedBanks, readAccessTokens } from "@/lib/plaid/store";

// A Plaid Link token for the browser (US-12). With { bankId }, Link opens in
// update mode on that bank's Item, for a bank that needs the student to sign
// in again. Without, Link adds a bank: the first, or another one (Ben, Dec 4:
// a student may link every bank they use). In production only pilot students
// get a token, and a new bank only while their allowance and the budget have
// room (lib/plaid/pilot.ts), so Link never opens for a bank the app would then
// refuse.
export async function POST(request: Request): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");
  const config = plaidConfig();
  if (!config) return safeToSpendOff();
  // No body asks for a new bank.
  const choice = bankChoiceSchema.safeParse((await parseJson(request)) ?? {});
  if (!choice.success) return validationError(choice.error);

  const access = await linkAccess(student, config);
  if (!access.ok) return databaseError("plaid_pilot_read", access.error);
  if (access.value === "none") return pilotOnly();

  const banks = await linkedBanks(student);
  if (!banks.ok) return databaseError("bank_link_read", banks.error);
  let accessToken: string | undefined;
  const { bankId } = choice.data;
  if (bankId !== undefined) {
    const bank = banks.value.find((entry) => entry.id === bankId);
    if (!bank) return notLinked();
    if (bank.status === "relink_needed") return relinkNeeded();
    if (bank.status !== "reconnect_needed") return alreadyLinked();
    const stored = await readAccessTokens(student, config);
    if (!stored.ok) return databaseError("bank_link_secret_read", stored.error);
    const item = stored.value.find((entry) => entry.bankId === bankId);
    if (item?.kind !== "token") return relinkNeeded();
    accessToken = item.accessToken;
  } else {
    // Update mode reuses the Item, so only a new bank needs a slot.
    if (access.value !== "open") return itemBudgetFull();
    if (banks.value.length >= MAX_BANKS) return bankLimit();
  }

  const link = await createLinkToken(config, student.studentId, accessToken);
  if (!link.ok) return bankUnreachable();
  return Response.json(
    {
      linkToken: link.data.link_token,
      studentId: student.studentId,
      expiration: new Date(link.data.expiration).toISOString(),
      mode: accessToken ? "update" : "create",
    },
    { headers: NO_STORE },
  );
}
