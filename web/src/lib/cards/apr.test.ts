import { describe, expect, it } from "vitest";

import { PURCHASE_APR, purchaseApr } from "./apr";
import { listCards } from "./catalog";

const entries = Object.entries(PURCHASE_APR);
const STATUSES = ["verified", "no_interest", "not_verified", "not_offered"];

describe("purchase APRs", () => {
  // A new card cannot ship without one: read its issuer's page, or record
  // that no rate could be read.
  it("has an entry with a known status for every catalog card, and only those", () => {
    expect(entries.map(([id]) => id)).toEqual(listCards().map((card) => card.id));
    for (const [id, apr] of entries) expect(STATUSES, id).toContain(apr.status);
    expect(purchaseApr("not-a-card")).toBeNull();
  });

  it("names the page that was read and the day, for every card", () => {
    for (const [id, apr] of entries) {
      expect(apr.sourceUrl, id).toMatch(/^https:\/\/\S+$/);
      expect(apr.verifiedAt, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(apr.verifiedAt)), id).toBe(false);
      // No rate can have been read before this data existed, or in the future.
      expect(apr.verifiedAt >= "2026-12-09", id).toBe(true);
      expect(apr.verifiedAt <= new Date().toISOString().slice(0, 10), id).toBe(true);
    }
  });

  // Whole basis points between 10% and 36%, the range US card issuers charge.
  // A typed-in percent (29.24) or a slipped digit (292, 29240) fails here.
  it("keeps every read rate a whole number of basis points, low to high, within what cards charge", () => {
    for (const [id, apr] of entries) {
      if (apr.status !== "verified") continue;
      for (const bps of [apr.minBps, apr.maxBps]) {
        expect(Number.isInteger(bps), id).toBe(true);
        expect(bps, id).toBeGreaterThanOrEqual(1000);
        expect(bps, id).toBeLessThanOrEqual(3600);
      }
      expect(apr.minBps, id).toBeLessThanOrEqual(apr.maxBps);
      expect(typeof apr.variable, id).toBe("boolean");
    }
  });

  it("keeps every intro rate below the rate that follows, for 1 to 24 months", () => {
    const withIntro = entries.filter(([, apr]) => apr.status === "verified" && apr.intro !== null);
    expect(withIntro.length).toBeGreaterThan(0);
    for (const [id, apr] of withIntro) {
      if (apr.status !== "verified" || !apr.intro) continue;
      expect(Number.isInteger(apr.intro.bps), id).toBe(true);
      expect(apr.intro.bps, id).toBeGreaterThanOrEqual(0);
      expect(apr.intro.bps, id).toBeLessThan(apr.minBps);
      expect(Number.isInteger(apr.intro.months), id).toBe(true);
      expect(apr.intro.months, id).toBeGreaterThanOrEqual(1);
      expect(apr.intro.months, id).toBeLessThanOrEqual(24);
    }
  });

  // The type allows no rate on these; this catches one added by a cast or a
  // loosened type. A rate that was not read is never guessed.
  it("carries no number where no rate was read", () => {
    for (const [id, apr] of entries) {
      if (apr.status === "verified") continue;
      for (const field of ["minBps", "maxBps", "variable", "intro"]) expect(apr, id).not.toHaveProperty(field);
    }
  });

  // These change only on purpose: re-read the issuer's page, then move the card.
  it("lists the cards with no rate, by name", () => {
    const withStatus = (status: string) => entries.filter(([, apr]) => apr.status === status).map(([id]) => id);
    expect(withStatus("not_verified")).toEqual(["citi-strata", "citi-double-cash", "citi-simplicity", "citi-diamond-preferred", "citi-secured"]);
    expect(withStatus("not_offered")).toEqual(["chase-slate-edge"]);
    expect(withStatus("no_interest")).toEqual(["chime-card"]);
    expect(withStatus("verified")).toHaveLength(46);
  });

  it("marks a card the issuer no longer offers only when the catalog has it closed", () => {
    for (const card of listCards()) {
      if (purchaseApr(card.id)?.status === "not_offered") expect(card.openToNewApplicants, card.id).toBe(false);
    }
  });
});
