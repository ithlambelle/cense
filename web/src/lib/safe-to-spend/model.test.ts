// Created with Claude Code (2026-12-04).
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { safeToSpendModel } from "./model";

describe("safeToSpendModel", () => {
  it("is v2 only when SAFE_TO_SPEND_MODEL says exactly v2", () => {
    expect(safeToSpendModel({ SAFE_TO_SPEND_MODEL: "v2" })).toBe("v2");
    expect(safeToSpendModel({ SAFE_TO_SPEND_MODEL: " v2 " })).toBe("v2");
    expect(safeToSpendModel({})).toBe("v1");
    expect(safeToSpendModel({ SAFE_TO_SPEND_MODEL: "" })).toBe("v1");
    expect(safeToSpendModel({ SAFE_TO_SPEND_MODEL: "V2" })).toBe("v1");
    expect(safeToSpendModel({ SAFE_TO_SPEND_MODEL: "true" })).toBe("v1");
  });
});
