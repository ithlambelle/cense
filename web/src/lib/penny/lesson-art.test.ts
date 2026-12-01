import { existsSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PENNY_ANSWER_IDS } from "@/lib/penny/answers";
import { LESSON_ART_IDS, lessonArt } from "@/lib/penny/lesson-art";

describe("lessonArt", () => {
  it("only names checked answers, each with its file in public/", () => {
    for (const id of LESSON_ART_IDS) {
      expect(PENNY_ANSWER_IDS).toContain(id);
      const art = lessonArt(id);
      expect(art?.alt.length).toBeGreaterThan(20);
      expect(existsSync(join(process.cwd(), "public", art!.src))).toBe(true);
    }
  });

  it("has nothing for an answer without a scene", () => {
    expect(lessonArt("credit-score")).toBeUndefined();
  });
});
