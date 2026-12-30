import "server-only";

import type { Student } from "@/lib/api/auth";
import { needsWelcome } from "@/lib/first-login";
import { ROUTES } from "@/lib/routes";
import { loadStudentSnapshot } from "@/lib/student-data";

// Created with Claude Code (2026-12-07). Where a signed-in student lands
// (plan A1.3): /start sends them here after sign-in, and Welcome (/) sends a
// signed-in visitor straight here too, so opening censefinance.com costs one
// redirect instead of two. A student who has not seen the first sign-in
// welcome goes there (Flow 1, lib/first-login), before anything else is read.
// Then: anyone tracking a card goes Home; a finished quiz with nothing tracked
// goes to the result; everyone else goes Home, which offers the quiz.
export async function landingPath(student: Student): Promise<string> {
  if (await needsWelcome(student)) return ROUTES.startWelcome;
  const { applications, quiz } = await loadStudentSnapshot(student);
  if (applications.length === 0 && quiz.kind !== "quiz_unfinished") return ROUTES.results;
  return ROUTES.home;
}
