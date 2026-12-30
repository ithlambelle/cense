// Created with Claude Code (2026-11-26). PUT and DELETE /api/v1/me/goal: the
// one thing a student is saving for (US-17, Demo Day step 4), with its plan.
// The screens read the goal on the server (lib/goals/store.ts), so there is
// no GET. A goal that needs more a month than fits after the student's bills
// is not saved (Ben, Dec 9; lib/goals/fit.ts): 409 goal_does_not_fit.
import { authenticatedStudent } from "@/lib/api/auth";
import { databaseError } from "@/lib/api/database";
import { apiError, parseJson, validationError } from "@/lib/api/errors";
import { saveGoalSchema } from "@/lib/api/goals";
import { doesNotFitLine } from "@/lib/goals/copy";
import { goalName } from "@/lib/goals/presets";
import { addMonthsIso, easternToday, MAX_YEARS } from "@/lib/goals/plan";
import { removeGoal, saveGoal } from "@/lib/goals/store";
import { loadSafeToSpend } from "@/lib/plaid/store";

const NO_STORE = { "Cache-Control": "no-store" };

export async function PUT(request: Request): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");

  const parsed = saveGoalSchema.safeParse(await parseJson(request));
  if (!parsed.success) return validationError(parsed.error);

  // Today is allowed, for a student whose own calendar is a day behind the
  // app's; the screen asks for a date after today. ISO dates compare as text.
  const today = easternToday();
  const { targetDate } = parsed.data;
  if (targetDate != null && (targetDate < today || targetDate > addMonthsIso(today, MAX_YEARS * 12))) {
    return apiError(400, "invalid_request", "Pick a date between today and 30 years from now.");
  }

  const name = goalName(parsed.data.preset, parsed.data.name);
  if (name === null) return apiError(400, "invalid_request", "Say what it’s for, in up to 40 characters.");

  // The month the goal has to fit in: safe to spend v2's, the one Home shows.
  // With v2 off, no bank or no pay found there is none, and nothing is
  // judged. Pay off my card sets nothing aside, so it is never read.
  const money = parsed.data.preset === "pay_off_card" ? null : await loadSafeToSpend(student);
  if (money && !money.ok) return databaseError("goal_save", money.error);

  const saved = await saveGoal(student, { ...parsed.data, name }, today, money?.value?.plan ?? null);
  if (!saved.ok && "doesNotFit" in saved) {
    const { needsCents, fitsCents } = saved.doesNotFit;
    console.warn(JSON.stringify({ event: "goal_does_not_fit", at: "save" }));
    return apiError(409, "goal_does_not_fit", doesNotFitLine(needsCents, fitsCents), { monthlyCents: needsCents, fitsCents });
  }
  if (!saved.ok) return databaseError("goal_save", saved.error);
  return Response.json({ goal: saved.value }, { headers: NO_STORE });
}

export async function DELETE(): Promise<Response> {
  const student = await authenticatedStudent();
  if (!student) return apiError(401, "unauthorized", "Sign in to continue.");

  // Its set-aside goes too when it still holds what Accept plan wrote.
  const removed = await removeGoal(student);
  if (!removed.ok) return databaseError("goal_delete", removed.error);
  return Response.json({ setAsideCleared: removed.value }, { headers: NO_STORE });
}
