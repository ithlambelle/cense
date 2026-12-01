import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {expect,it} from "vitest";
it.each(["student-budget", "fixed-vs-variable", "needs-vs-wants", "credit-limit-utilization", "secured-card", "avoid-interest", "emergency-fund", "automatic-saving"])("ships the matching full-resolution artwork for %s", id => {
 const bytes=readFileSync(resolve(process.cwd(),"public/illustrations/penny-lessons/matched-v3",`${id}.png`));
 expect(bytes.subarray(0,8).toString("hex")).toBe("89504e470d0a1a0a");
 expect(bytes.readUInt32BE(16)).toBeGreaterThanOrEqual(1024);
 expect(bytes.readUInt32BE(20)).toBeGreaterThanOrEqual(1024);
 expect(bytes.length).toBeLessThan(6_000_000);
});
it("keeps motion finite and disables every animation for reduced motion",()=>{
 const css=readFileSync(resolve(process.cwd(),"src/components/learn/penny-lesson-visual.module.css"),"utf8");
 expect(css).not.toContain("infinite");
 expect(css).toContain("prefers-reduced-motion: reduce");
 expect(css).toContain(".characterMotion,.propsMotion,.step { animation: none; }");
});
