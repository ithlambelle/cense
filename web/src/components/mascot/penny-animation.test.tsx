// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PennyAnimation } from "./penny-animation";

describe("PennyAnimation", () => {
  it("offers a still source for reduced motion and decorative fixed dimensions", () => {
    const { container } = render(<PennyAnimation pose="hello" size={230} height={301} priority />);
    const source = container.querySelector("source");
    expect(source?.media).toBe("(prefers-reduced-motion: reduce)");
    expect(source?.srcset).toBe("/mascot/astro-pig/animations/hello-still.png 256w, /mascot/astro-pig/animations/hello-still@2x.png 512w");
    expect(container.querySelector("img")?.getAttribute("srcset")).toBeNull();
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/mascot/astro-pig/rigs/hello.svg");
    expect(container.querySelector("img")?.getAttribute("sizes")).toBe("230px");
    const img = container.querySelector("img")!;
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("width")).toBe("230");
    expect(img.getAttribute("height")).toBe("301");
    expect(img.getAttribute("loading")).toBe("eager");
  });
  it("does not send a large welcome export to small Penny icons", () => {
    const { container } = render(<PennyAnimation pose="hello" size={60} />);
    expect(container.querySelector("img")?.getAttribute("srcset")).toBeNull();
    // The small rig: 256 px layers, about 65 KB instead of 920 KB.
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/mascot/astro-pig/rigs/sm/hello.svg");
  });
  it("uses the small rig up to 128 px and the full one above", () => {
    const src = (size: number) => render(<PennyAnimation pose="thinking" size={size} />).container.querySelector("img")?.getAttribute("src");
    expect(src(48)).toBe("/mascot/astro-pig/rigs/sm/thinking.svg");
    expect(src(128)).toBe("/mascot/astro-pig/rigs/sm/thinking.svg");
    expect(src(129)).toBe("/mascot/astro-pig/rigs/thinking.svg");
  });
  it("loads a still instead of decoding animation when not playing", () => {
    const { container } = render(<PennyAnimation pose="sleepy" size={60} animate={false} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/mascot/astro-pig/animations/sleepy-still.png");
  });
});

it("keeps the previous WebP renderer available explicitly", () => {
 const { container } = render(<PennyAnimation pose="hello" size={230} format="webp" />);
 expect(container.querySelector("img")?.getAttribute("srcset")).toContain("hello@2x.webp 512w");
});
