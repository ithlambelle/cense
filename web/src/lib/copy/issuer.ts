// Fixed wording for the hand-off to a card issuer. Source: story US-06. Change
// only when the source changes. Notes N1 and N2 come from cardNotes in the
// fit tier rules, so they are never repeated here.
export const PREAPPROVAL_LABEL = "Check if you’re preapproved";
export const PREAPPROVAL_LINE = "This check won’t affect your credit score.";
export const HAND_OFF_LINE =
  "Cense doesn’t submit applications or see your credit report. Preapproval is not a guarantee of approval.";
export const DID_YOU_APPLY = "Did you finish applying?";

// A card the issuer no longer opens (openToNewApplicants false): kept in the
// catalog so a student who has it can still find it, with no hand-off.
export function closedLine(issuer: string): string {
  return `${issuer} no longer takes applications for this card.`;
}

export function applyLabel(issuer: string): string {
  return `Apply on ${issuer}’s site`;
}

// The shorter label on the top match on Your match ("Apply at Discover", Figma 821:9231).
export function applyAtLabel(issuer: string): string {
  return `Apply at ${issuer}`;
}

// Only an https address returned by the API may be opened (never http,
// javascript: or anything else). Returns null when it must not be opened.
export function safeIssuerUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  return url.protocol === "https:" ? url.toString() : null;
}
