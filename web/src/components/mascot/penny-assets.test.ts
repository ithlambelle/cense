import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { PENNY_ANIMATIONS } from "./penny-animations";

// Guard the shipped files themselves: a CSS reduced-motion rule cannot stop
// an infinite WebP, so inspect its real animation metadata and still export.
describe("Penny animation assets", () => {
  for (const pose of ["hello", "proud"]) {
    it(`${pose} has an original-resolution welcome export`, () => {
      const base = resolve(process.cwd(), "public/mascot/astro-pig/animations", pose);
      const webp = readFileSync(`${base}@2x.webp`);
      expect(webp.readUIntLE(24, 3) + 1).toBe(512);
      expect(webp.readUIntLE(27, 3) + 1).toBe(512);
      expect(webp.length).toBeLessThan(3_000_000);
      const png = readFileSync(`${base}-still@2x.png`);
      expect(png.readUInt32BE(16)).toBe(512);
      expect(png.readUInt32BE(20)).toBe(512);
    });
  }
  for (const pose of Object.keys(PENNY_ANIMATIONS)) {
    it(`${pose} plays a finite short cycle and has a matching-size PNG fallback`, () => {
      const base = resolve(process.cwd(), "public/mascot/astro-pig/animations", pose);
      const webp = readFileSync(`${base}.webp`);
      expect(webp.toString("ascii", 0, 4)).toBe("RIFF");
      expect(webp.toString("ascii", 8, 12)).toBe("WEBP");
      let loop: number | undefined;
      let duration = 0;
      let frames = 0;
      for (let offset = 12; offset + 8 <= webp.length;) {
        const tag = webp.toString("ascii", offset, offset + 4);
        const size = webp.readUInt32LE(offset + 4);
        if (tag === "ANIM") loop = webp.readUInt16LE(offset + 12);
        if (tag === "ANMF") { frames++; duration += webp.readUIntLE(offset + 20, 3); }
        offset += 8 + size + (size % 2);
      }
      expect(loop).toBe(1);
      expect(frames).toBeGreaterThan(1);
      expect(duration).toBeGreaterThan(0);
      expect(duration).toBeLessThanOrEqual(5000);
      expect(webp.length).toBeLessThan(1_000_000);
      // VP8X holds the real animation canvas size, not just the PNG still.
      expect(webp.toString("ascii", 12, 16)).toBe("VP8X");
      expect(webp.readUIntLE(24, 3) + 1).toBe(256);
      expect(webp.readUIntLE(27, 3) + 1).toBe(256);
      const png = readFileSync(`${base}-still.png`);
      expect(png.toString("ascii", 1, 4)).toBe("PNG");
      expect(png.readUInt32BE(16)).toBe(256);
      expect(png.readUInt32BE(20)).toBe(256);
    });
  }
});
