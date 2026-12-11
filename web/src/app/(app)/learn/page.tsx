import type { Metadata } from "next";

import { LearnHub } from "@/components/learn/learn-hub";
import { pennyConfigured } from "@/lib/penny/ask";
import { ROUTES } from "@/lib/routes";
import { requireStudent } from "@/lib/session";

export const metadata: Metadata = { title: "Learn | CENSE" };

export default async function LearnPage() {
  await requireStudent(ROUTES.learn);
  return <LearnHub animatedPenny={process.env.CENSE_PENNY_ANIMATIONS === "true"} canType={pennyConfigured()} />;
}
