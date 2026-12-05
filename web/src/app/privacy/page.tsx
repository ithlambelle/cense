import type { Metadata } from "next";

import { PolicyView } from "@/components/privacy/policy-view";

export const metadata: Metadata = { title: "Privacy Policy | CENSE" };

// Open to everyone, signed in or not: sign-up, Link your bank and Google's
// sign-in consent screen all link here.
export default function PrivacyPolicyPage() {
  return <PolicyView />;
}
