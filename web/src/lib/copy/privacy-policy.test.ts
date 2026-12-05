import { describe, expect, it } from "vitest";

import { POLICY_INTRO, POLICY_SECTIONS, policyText, type Rich } from "./privacy-policy";

const links = (rich: Rich) => rich.flatMap((s) => (typeof s === "string" ? [] : [s.href]));

describe("the public privacy policy", () => {
  const text = policyText();

  it("makes the four disclosures the law clinic asked for (Dec 3, 2026)", () => {
    // What Plaid keeps and how Cense uses it.
    expect(text).toContain("What Plaid keeps.");
    expect(text).toContain("Plaid’s End User Privacy Policy");
    // Not financial advice.
    expect(text).toContain("not a financial advisor");
    // The nature of card links.
    expect(text).toContain("Today no link in Cense pays us.");
    // Consent before recording calls.
    expect(text).toContain("we ask before recording and record only if you agree");
  });

  it("lists every kind of student data Cense stores, goals included", () => {
    for (const thing of ["Quiz answers", "Cards you track", "Your goal", "up to 2 years of history", "the other party’s name", "city and state"]) {
      expect(text).toContain(thing);
    }
  });

  it("covers what #184 and #190 change and how long interviews are kept", () => {
    expect(text).toContain("we keep only its last 4 digits");
    expect(text).toContain("only our server saves transactions");
    expect(text).toContain("You can link one or more banks through Plaid.");
    expect(text).toContain("Your answers about bills stay until your last bank is disconnected");
    expect(text).toContain("Interview notes, transcripts and recordings: until you ask us to delete them.");
  });

  it("never promises what main does not do yet", () => {
    expect(text).not.toMatch(/\[|Planned|verify|Clinic:/);
    // Inactive-account deletion is a plan, said as one.
    expect(text).toContain("We plan to delete accounts that go 24 months without a sign-in");
  });

  it("uses no em dashes and has a unique id for every section", () => {
    expect(text).not.toContain("\u2014");
    const ids = POLICY_SECTIONS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("links only to https pages and the privacy mailbox", () => {
    const hrefs = [
      ...links(POLICY_INTRO),
      ...POLICY_SECTIONS.flatMap((section) =>
        section.blocks.flatMap((block) =>
          block.kind === "p" ? links(block.text) : block.kind === "list" ? block.items.flatMap(links) : [],
        ),
      ),
    ];
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) expect(href).toMatch(/^(https:\/\/|mailto:privacy@censefinance\.com$)/);
  });
});
