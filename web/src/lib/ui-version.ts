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

// - cardScreen "combined": the screen a card on Home opens, Flow 2 Combined
//   (Figma D1 821:9043, D2 821:9122), chosen by Ben on Dec 9. "list": the
//   setup list (I1, components/setup/card-setup-list.tsx) live until then.

export type ChoiceCardLook = "borderless" | "legacy";
export type NavLook = "five-tab" | "legacy";
export type CardScreenLook = "combined" | "list";

export const UI_VERSION: { choiceCard: ChoiceCardLook; nav: NavLook; cardScreen: CardScreenLook } = {
  choiceCard: "borderless",
  nav: "five-tab",
  cardScreen: "combined",
};
