import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { NAV_LAYER } from "./ui/bottom-nav";

// The results card's Check preapproval and Apply buttons are raised (z-1) over
// the card's stretched link, and painted over the bottom bar while scrolling
// (Ben's phone, Dec 1). The bar's box is sticky, which makes its own layer, so
// only a z-index on that box keeps the bar above raised content. Every screen
// uses NAV_LAYER for it.
const SRC = join(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

// The z-index of every raised layer in a class string, in the app's own code.
function zLayers(text: string): number[] {
  return [...text.matchAll(/(?<![\w-])z-(\d+)(?![\w-])/g)].map((match) => Number(match[1]));
}

describe("the bottom bar's layer", () => {
  it("is sticky to the bottom and above raised content", () => {
    expect(NAV_LAYER).toContain("sticky");
    expect(NAV_LAYER).toContain("bottom-0");
    expect(zLayers(NAV_LAYER)).toEqual([30]);
  });

  it("wraps the bar on every screen that puts it in a box", () => {
    const loose = sourceFiles(SRC).flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [...text.matchAll(/<div className="([^"]*)">\s*(?:\{[^}]*\?\s*)?<BottomNav\b/g)].map((match) => `${relative(SRC, file)}: "${match[1]}"`);
    });
    expect(loose).toEqual([]);
  });

  it("stays above every in-page layer, and below the sheet and the confetti", () => {
    const overlays = ["components/ui/sheet.tsx", "components/home/approved-card.tsx"];
    const inPage = sourceFiles(SRC)
      .filter((file) => !overlays.some((overlay) => file.endsWith(overlay)) && !file.endsWith("bottom-nav.tsx") && !file.endsWith("bottom-nav-three-tab.tsx"))
      .flatMap((file) => zLayers(readFileSync(file, "utf8")).map((z) => ({ file: relative(SRC, file), z })));
    expect(inPage.filter(({ z }) => z >= 30)).toEqual([]);
    // The sheet's backdrop and panel, both above the bar.
    expect(zLayers(readFileSync(join(SRC, "components/ui/sheet.tsx"), "utf8"))).toEqual([40, 40]);
    expect(zLayers(readFileSync(join(SRC, "components/home/approved-card.tsx"), "utf8"))).toContain(50);
  });
});
