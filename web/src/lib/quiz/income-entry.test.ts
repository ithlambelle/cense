import { describe, expect, it } from "vitest";
import { incomeChoice } from "./income-entry";
describe("optional exact income input", () => {
  it.each([["0", "none"], ["4,999.99", "under-5k"], ["5,000", "5k-to-15k"], ["15,000", "5k-to-15k"], ["15,000.01", "over-15k"]])("maps %s without changing the existing bands", (value, choice) => expect(incomeChoice(value)).toBe(choice));
  it.each(["", "-1", "1e4", "12,34", "1.001", "1000001"])("rejects malformed/out-of-range %s", value => expect(incomeChoice(value)).toBeNull());
});
