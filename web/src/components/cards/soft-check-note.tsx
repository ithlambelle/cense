// Created with Claude Code (2026-12-08). The line that says the preapproval
// check won't affect a credit score, with "See why" opening Penny's checked
// answer, which names its source. Shown right under the preapproval button,
// on Your match and on the card page, where the student decides whether to
// tap: four students assumed the check was a hard pull, and two did not tap
// (Mikhaela, Lily, Taral, Ella). As SecuredNote: the Design System's Note
// line and text link, and the link shows only to a signed-in student, since
// Ask Penny needs an account.
import Link from "next/link";

import { NoteLine } from "@/components/ui/note";
import { PREAPPROVAL_LINE, PREAPPROVAL_LINK } from "@/lib/copy/issuer";
import { pennyPath } from "@/lib/routes";
import { cn } from "@/lib/utils";

// `from` is where Ask Penny's back arrow returns (lib/penny/navigation.ts):
// null leaves the link out.
export function SoftCheckNote({ from, className }: { from: string | null; className?: string }) {
  return (
    <NoteLine className={cn("my-1 text-center", className)}>
      {PREAPPROVAL_LINE}
      {from !== null ? (
        <>
          {" "}
          {/* A 44px tap area around the words (after:-inset-3.5, as SecuredNote).
              my-1 on the line keeps it off the buttons above and below. */}
          <Link
            href={pennyPath(PREAPPROVAL_LINK.answerId, from)}
            aria-label={`${PREAPPROVAL_LINK.label} ${PREAPPROVAL_LINK.context}`}
            className="relative whitespace-nowrap text-violet underline underline-offset-2 after:absolute after:-inset-3.5 hover:text-violet-deep focus-visible:outline-2 focus-visible:outline-ring"
          >
            {PREAPPROVAL_LINK.label}
          </Link>
        </>
      ) : null}
    </NoteLine>
  );
}
