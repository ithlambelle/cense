import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { devPagesEnabled } from "@/lib/dev-only";

import { QuizPreview } from "./quiz-preview";

export const metadata: Metadata = { title: "Quiz preview", robots: { index: false } };

// ?bank=1: as a student whose bank shows $612.50 every two weeks and a credit card.
export default async function QuizPreviewPage({ searchParams }: { searchParams: Promise<{ bank?: string }> }) {
  if (!devPagesEnabled()) notFound();
  const { bank } = await searchParams;
  return <QuizPreview fromBank={bank === "1" ? { annualIncomeCents: 61_250 * 26, hasCard: true } : null} />;
}
