import type { Metadata } from "next";

import { AccountView } from "@/components/account/account-view";
import { homeState } from "@/lib/home/state";
import { plaidConfig } from "@/lib/plaid/config";
import { linkStatus } from "@/lib/plaid/store";
import { profileUpdates, type ProfileUpdates } from "@/lib/profile-updates";
import { loadInAppReminders } from "@/lib/reminders/in-app-data";
import { ROUTES } from "@/lib/routes";
import { requireStudent } from "@/lib/session";
import type { Student } from "@/lib/api/auth";
import { loadStudentSnapshot, loadWaitingOnLetter } from "@/lib/student-data";

export const metadata: Metadata = { title: "Your account | CENSE" };

// The sent reminder emails, read as Updates reads them, so Profile's "new"
// count matches that screen. The section is extra: a failed read leaves it
// out and the page still works.
async function loadUpdates(student: Student): Promise<ProfileUpdates | null> {
  try {
    const { reminders, cards, timeZone } = await loadInAppReminders(student);
    return profileUpdates(reminders, cards, timeZone);
  } catch {
    console.warn(JSON.stringify({ event: "profile_updates_read_failed" }));
    return null;
  }
}

export default async function AccountPage() {
  const student = await requireStudent(ROUTES.settings);
  const [{ applications, quiz, quizAnswered }, updates, bank] = await Promise.all([
    loadStudentSnapshot(student),
    loadUpdates(student),
    linkStatus(student),
  ]);
  // Every tracked card, in Home's order: the one Home leads with first, then
  // "Your other cards". Students expected all their cards in one place, the
  // one they added themselves included (Hailey, Abhi), and Profile showed
  // one, with no way from here to the others. Denied cards past the first open
  // their plan, or their denial options while they wait on the letter, as on
  // Home: read only when one is listed, and a failed read opens the plan.
  const home = homeState(applications, quiz, quizAnswered);
  const cards = home.kind === "tracking" ? [home.primary, ...home.others] : [];
  const waitingOnLetter = cards.slice(1).some((application) => application.status === "rejected") ? await loadWaitingOnLetter(student) : [];
  return (
    <AccountView
      email={student.email}
      cards={cards}
      waitingOnLetter={waitingOnLetter ?? []}
      quizAnswered={quizAnswered}
      quizResult={quiz.kind}
      updates={updates}
      // Accounts opens the linked bank (Figma E4), so it shows only once one is linked.
      bankLinked={plaidConfig() !== null && bank.ok && bank.value !== null}
    />
  );
}
