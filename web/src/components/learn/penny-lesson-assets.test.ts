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
