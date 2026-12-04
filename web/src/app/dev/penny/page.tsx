import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { devPagesEnabled } from "@/lib/dev-only";

import { PennyGallery } from "./penny-gallery";

export const metadata: Metadata = { title: "Penny animation preview | CENSE", robots: { index: false, follow: false } };

export default function PennyPreviewPage() {
  if (!devPagesEnabled()) notFound();
  return <PennyGallery />;
}
