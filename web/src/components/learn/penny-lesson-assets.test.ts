// @vitest-environment jsdom
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {expect, it} from "vitest";
it.each(["student-budget", "fixed-vs-variable", "needs-vs-wants", "credit-limit-utilization", "secured-card", "avoid-interest", "emergency-fund", "automatic-saving"])("ships a lightweight, self-contained vector drawing for %s", id => {
 const svg = readFileSync(resolve(process.cwd(), "public/illustrations/penny-lessons/flat-v2", `${id}.svg`), "utf8");
 const doc = new DOMParser().parseFromString(svg,"image/svg+xml");
 expect(doc.querySelector("parsererror")).toBeNull();
 expect(doc.documentElement.getAttribute("viewBox")).toBe("0 0 480 320");
 expect(doc.querySelector("image, script, foreignObject, filter, linearGradient, radialGradient")).toBeNull();
 expect(svg).not.toMatch(/(?:href|onload|onclick)=|url\(/i);
 expect(svg.length).toBeLessThan(15000);
});

it.each(["student-budget", "fixed-vs-variable", "needs-vs-wants", "credit-limit-utilization", "secured-card", "avoid-interest", "emergency-fund", "automatic-saving"])("keeps %s mouth-free, on four hooves and offers a motion-free alternative", id => {
 const base = resolve(process.cwd(), "public/illustrations/penny-lessons/flat-v2", id);
 for (const suffix of [".svg", "-still.svg"]) {
  const svg = readFileSync(base + suffix, "utf8");
  const doc = new DOMParser().parseFromString(svg,"image/svg+xml");
  expect(doc.querySelectorAll('[data-part="hoof"]')).toHaveLength(4);
  expect(doc.querySelector('[data-part="mouth"]')).toBeNull();
  // Guard the earlier smile specifically, rather than just an optional label.
  expect(svg).not.toContain("M0-20Q8-12 17-21");
  const belly = doc.querySelector('[data-part="belly"]')!;
  expect(Number(belly.getAttribute("rx"))).toBeGreaterThan(Number(belly.getAttribute("ry")));
  const css = doc.querySelector("style")?.textContent ?? "";
  if (suffix === "-still.svg") expect(css).toBe("");
  else {
   expect(css).toContain("prefers-reduced-motion: reduce");
   expect(css).not.toContain("infinite");
   expect(css).toContain("animation:none !important");
   expect(css).not.toContain("transform:none !important");
  }
 }
});
