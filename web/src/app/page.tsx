import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { WelcomeScreen } from "@/components/welcome/welcome-screen";
import { authenticatedStudent } from "@/lib/api/auth";
import { landingPath } from "@/lib/landing";

export const metadata: Metadata = { title: "Find your first credit card | CENSE" };

// Welcome is for new visitors. A signed-in student goes straight to the screen
// /start would pick for them (lib/landing.ts), one redirect instead of two.
export default async function WelcomePage() {
  const student = await authenticatedStudent();
  if (student) redirect(await landingPath(student));
  return <WelcomeScreen />;
}
