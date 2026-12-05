import type { Metadata } from "next";

import { DeniedOptionsView } from "@/components/denied/options-view";
import { ReminderArrival } from "@/components/home/reminder-arrival";
import { applicationParam } from "@/lib/denied";
import { REMINDER_PARAM, reminderKindParam, ROUTES } from "@/lib/routes";
import { requireStudent } from "@/lib/session";
import { loadApplicationDetail } from "@/lib/student-data";

export const metadata: Metadata = { title: "Denial options | CENSE" };

// Opened from the "Has your letter come?" email's button
// (?reminder=letter_check), it counts the visit.
export default async function DeniedPage({ searchParams }: PageProps<"/denied">) {
  const student = await requireStudent(ROUTES.home);
  const params = await searchParams;
  const fromReminder = reminderKindParam(params[REMINDER_PARAM]);
  const applicationId = applicationParam(params.application);
  const application = applicationId ? await loadApplicationDetail(student, applicationId).catch(() => null) : null;
  return (
    <>
      {fromReminder ? <ReminderArrival kind={fromReminder} /> : null}
      <DeniedOptionsView applicationId={applicationId} waitingOnLetter={application?.denialReason === "no_letter_yet"} />
    </>
  );
}
