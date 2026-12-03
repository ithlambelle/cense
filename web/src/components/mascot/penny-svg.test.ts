// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { PENNY_ANIMATIONS } from "./penny-animations";
for (const [dir, limit] of [["rigs", 1_100_000], ["rigs/sm", 100_000]] as const)
for (const pose of Object.keys(PENNY_ANIMATIONS)) {
 it(`${dir}/${pose} ships a self-contained finite SVG with reduced-motion support`, () => {
  const svg = readFileSync(resolve(process.cwd(), "public/mascot/astro-pig", dir, `${pose}.svg`), "utf8");
  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  expect(document.querySelector("parsererror")).toBeNull();
  expect(document.documentElement.getAttribute("viewBox")).toBeTruthy();
  expect(document.documentElement.getAttribute("class")).toContain("anim-");
  expect(document.querySelector("script, foreignObject, use")).toBeNull();
  for (const image of document.querySelectorAll("image")) expect(image.getAttribute("href") ?? image.getAttribute("xlink:href")).toMatch(/^data:image\/(webp|png);base64,/);
  const css = document.querySelector("style")!.textContent!;
  expect(css).not.toContain("infinite");
  expect(css).not.toMatch(/@import|url\s*\(/i);
  expect(css).toContain("prefers-reduced-motion: reduce");
  expect(css).toContain("animation: none !important");
  expect(svg.length).toBeLessThan(limit);
 });
}
