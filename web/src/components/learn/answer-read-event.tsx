"use client";

// Created with Claude Code (2026-12-09). Counts a checked answer read as a
// page in a Learn topic. The page itself is drawn on the server, and an
// analytics event can only be sent from the browser, so this small piece
// sends it and draws nothing.
import { useEffect, useRef } from "react";

import { track } from "@/lib/analytics";
import { PENNY_ANSWER_IDS } from "@/lib/penny/answers";

// The same event a tapped question has always sent (penny_question_asked,
// source topic), marked surface "page" so a read answer and a chat question
// are counted apart. Only the catalog answer id goes with it, the same for
// every student. Once per answer opened, also under Strict Mode's double
// effect in development and when Next question swaps the answer in place.
export function AnswerReadEvent({ answerId }: { answerId: string }) {
  const sent = useRef<string | null>(null);
  useEffect(() => {
    if (sent.current === answerId) return;
    sent.current = answerId;
    const answer_id = PENNY_ANSWER_IDS.find((id) => id === answerId);
    if (answer_id) track("penny_question_asked", { source: "topic", outcome: "answered", answer_id, surface: "page" });
  }, [answerId]);
  return null;
}
