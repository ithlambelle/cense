"use client";

import { useEffect } from "react";

import { FailedScreen } from "@/components/shell/status-screens";
import { reportError } from "@/lib/report-error";

// Created with Claude Code (2026-12-09). When a signed-in screen fails to
// render. The root error page (app/error.tsx) has no bottom bar and offers
// "Browse cards", so a student whose Home or Your money failed was dropped
// out of the app with no way back to it (code review, Dec 8). This one keeps
// the bar, as every signed-in screen does, and offers Home. Never shows the
// error itself. `retry` is the Next 16.3 error boundary prop.
export default function SignedInErrorPage({ error, retry }: { error: Error; retry: () => void }) {
  useEffect(() => {
    reportError("page", error);
  }, [error]);

  return <FailedScreen title="Something went wrong" message="It’s on our side, not yours. Please try again." onRetry={retry} />;
}
