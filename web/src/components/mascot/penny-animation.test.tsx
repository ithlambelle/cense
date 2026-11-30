// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PennyAnimation } from "./penny-animation";

describe("PennyAnimation", () => {
  it("offers a still source for reduced motion and decorative fixed dimensions", () => {
    const { container } = render(<PennyAnimation pose="hello" size={230} height={301} priority />);
    const source = container.querySelector("source");
    expect(source?.media).toBe("(prefers-reduced-motion: reduce)");
    expect(source?.srcset).toBe("/mascot/astro-pig/animations/hello-still.png");
    const img = container.querySelector("img")!;
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("width")).toBe("230");
    expect(img.getAttribute("height")).toBe("301");
    expect(img.getAttribute("loading")).toBe("eager");
  });
  it("loads a still instead of decoding animation when not playing", () => {
    const { container } = render(<PennyAnimation pose="sleepy" size={60} animate={false} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/mascot/astro-pig/animations/sleepy-still.png");
  });
});
