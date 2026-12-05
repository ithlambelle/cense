// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { Mascot, mascotRigPath } from "./mascot";

const POSES = ["happy", "idle", "sad", "swim"] as const;

describe("Mascot", () => {
  it("serves the smallest rig that stays sharp at 3x for its slot", () => {
    expect(mascotRigPath("idle", 72)).toBe("/mascot/astro-pig/rigs-mascot/sm/idle.svg");
    expect(mascotRigPath("idle", 128)).toBe("/mascot/astro-pig/rigs-mascot/sm/idle.svg");
    expect(mascotRigPath("happy", 157)).toBe("/mascot/astro-pig/rigs-mascot/md/happy.svg");
    expect(mascotRigPath("sad", 256)).toBe("/mascot/astro-pig/rigs-mascot/md/sad.svg");
    expect(mascotRigPath("swim", 300)).toBe("/mascot/astro-pig/rigs-mascot/swim.svg");
  });

  it("keeps a still for reduced motion and decorative fixed dimensions", () => {
    const { container } = render(<Mascot pose="sad" size={190} priority />);
    const source = container.querySelector("source");
    expect(source?.getAttribute("media")).toBe("(prefers-reduced-motion: reduce)");
    expect(source?.getAttribute("srcset")).toBe("/mascot/astro-pig/sad-still.png");
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/mascot/astro-pig/rigs-mascot/md/sad.svg");
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("width")).toBe("190");
    expect(img.getAttribute("loading")).toBe("eager");
  });
});

// The same rules as the Penny rigs (penny-svg.test.ts on the animation PRs):
// self-contained artwork, no script, single finite play, reduced motion.
for (const [dir, limit] of [["", 1_100_000], ["md/", 300_000], ["sm/", 100_000]] as const)
  for (const pose of POSES) {
    it(`rigs-mascot/${dir}${pose}.svg is self-contained, finite and respects reduced motion`, () => {
      const svg = readFileSync(resolve(process.cwd(), "public/mascot/astro-pig/rigs-mascot", `${dir}${pose}.svg`), "utf8");
      const document = new DOMParser().parseFromString(svg, "image/svg+xml");
      expect(document.querySelector("parsererror")).toBeNull();
      expect(document.documentElement.getAttribute("viewBox")).toBeTruthy();
      expect(document.querySelector("script, foreignObject, use")).toBeNull();
      for (const image of document.querySelectorAll("image")) expect(image.getAttribute("href") ?? image.getAttribute("xlink:href")).toMatch(/^data:image\/(webp|png);base64,/);
      const css = document.querySelector("style")!.textContent!;
      expect(css).not.toContain("infinite");
      expect(css).not.toMatch(/@import|url\s*\(/i);
      expect(css).toContain("prefers-reduced-motion: reduce");
      expect(svg.length).toBeLessThan(limit);
    });
  }
