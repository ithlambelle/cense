// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { PENNY_ANIMATIONS } from "./penny-animations";
for (const pose of Object.keys(PENNY_ANIMATIONS)) {
 it(`${pose} ships a self-contained finite SVG with reduced-motion support`, () => {
  const svg = readFileSync(resolve(process.cwd(), "public/mascot/astro-pig/rigs", `${pose}.svg`), "utf8");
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
  expect(svg.length).toBeLessThan(1_100_000);
 });
}

for (const pose of [...Object.keys(PENNY_ANIMATIONS), "happy", "idle", "sad", "swim"]) {
 it(`${pose} has a high-resolution static SVG alternative`, () => {
  const svg = readFileSync(resolve(process.cwd(), "public/mascot/astro-pig/rigs", `${pose}-still.svg`), "utf8");
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  expect(doc.querySelector("parsererror")).toBeNull();
  expect(doc.documentElement.getAttribute("class")).not.toContain("anim-");
  expect(doc.querySelectorAll("image").length).toBeGreaterThan(0);
 });
}
