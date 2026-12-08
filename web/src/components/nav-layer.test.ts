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
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

// Every z-index set in the app's own code: Tailwind's z-30 and z-[35], and an
// inline zIndex style.
function zLayers(text: string): number[] {
  const classes = [...text.matchAll(/(?<![\w-])z-(?:\[)?(\d+)\]?(?![\w-])/g)].map((match) => Number(match[1]));
  const styles = [...text.matchAll(/zIndex:\s*(\d+)/g)].map((match) => Number(match[1]));
  return [...classes, ...styles];
}

// The tag a <BottomNav> sits directly inside, when it sits inside one: the
// last opening tag before it with no closing tag in between (a conditional
// render, cond ? <BottomNav />, counts as inside).
function wrapperOf(before: string): string | null {
  const tags = [...before.matchAll(/<\/?([a-z][\w.]*)\b[^>]*>/g)];
  const last = tags[tags.length - 1];
  if (!last || last[0].startsWith("</") || last[0].endsWith("/>")) return null;
  return last[0];
}

describe("the bottom bar's layer", () => {
  it("is sticky to the bottom and above raised content", () => {
    expect(NAV_LAYER).toContain("sticky");
    expect(NAV_LAYER).toContain("bottom-0");
    expect(zLayers(NAV_LAYER)).toEqual([30]);
  });

  it("puts the bar straight in NAV_LAYER whenever it is in a box", () => {
    const sites = sourceFiles(SRC).flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [...text.matchAll(/<BottomNav\b/g)].map((match) => ({ file: relative(SRC, file), wrapper: wrapperOf(text.slice(0, match.index)) }));
    });
    expect(sites.length).toBeGreaterThan(20);
    expect(sites.filter(({ wrapper }) => wrapper !== null && !wrapper.includes("className={NAV_LAYER}"))).toEqual([]);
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
