import { describe, expect, it } from "vitest";
import { monthlySaving, studentCoverageLabel } from "./student-options";
describe("student savings periods", () => {
 it.each([["10", "daily", 30417], ["1200", "yearly", 10000], ["50", "weekly", 21667], ["50", "fortnightly", 10833], ["50", "twiceMonthly", 10000], ["50", "monthly", 5000]] as const)("converts %s %s into monthly cents", (amount, unit, expected) => expect(monthlySaving(amount, unit)).toBe(expected));
 it("enforces the existing API monthly cap after conversion", () => { expect(monthlySaving("100001", "monthly")).toBeNull(); expect(monthlySaving("1200000", "yearly")).toBe(10000000); });
 it.each(["-1", "1e3", "12,34", "0.001"])("rejects %s", amount => expect(monthlySaving(amount, "monthly")).toBeNull());
 it("does not imply a student has a car or separate rent", () => { expect(studentCoverageLabel("rent", "none")).toContain("dorm"); expect(studentCoverageLabel("car", "me")).toContain("public transit"); });
});
