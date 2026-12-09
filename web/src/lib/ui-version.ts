// Created with Claude Code (2026-11-21). Which version of a shared component
// the app draws. The main version is design's current component; the archived
// one is what the app showed before it, kept in components/legacy/ so a
// rollback is one word here and a deploy, with nothing restored from history
// (Ben, 2026-11-21: "make sure that nothing is fully deleted").
//
// - choiceCard "borderless": the Design System's Choice card · borderless
//   (Figma 765:2498), approved Nov 16. "legacy": the white card with a 1.5px
//   violet outline and the green-circle check (SelectionMark) that was live
//   until then.
// - nav "five-tab": the Design System's Bottom nav · 5 tabs (770:1029), Home,
//   Cards, Penny, Calendar and Profile, approved Nov 16. "legacy": the
//   three-tab bar with labels (Home, Cards, Learn) that was live until then.
// - learnAnswers "page": a question tapped on a Learn topic opens its checked
//   answer as a page to read (components/learn/answer-view.tsx; Ben, Dec 9:
//   "the topics should be readable text"). "chat": it opens in Ask Penny as a
//   chat bubble, as it did until then. Ask Penny itself is the same either way.

export type ChoiceCardLook = "borderless" | "legacy";
export type NavLook = "five-tab" | "legacy";
export type LearnAnswersLook = "page" | "chat";

export const UI_VERSION: { choiceCard: ChoiceCardLook; nav: NavLook; learnAnswers: LearnAnswersLook } = {
  choiceCard: "borderless",
  nav: "five-tab",
  learnAnswers: "page",
};
