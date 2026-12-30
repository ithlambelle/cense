import { redirect } from "next/navigation";

import { landingPath } from "@/lib/landing";
import { ROUTES } from "@/lib/routes";
import { requireStudent } from "@/lib/session";

// Where a student lands after signing in, decided on the server
// (lib/landing.ts).
export default async function StartPage() {
  const student = await requireStudent(ROUTES.start);
  redirect(await landingPath(student));
}
