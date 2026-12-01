// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PennyGallery } from "./penny-gallery";

describe("Penny review gallery", () => {
  it("loads no animations until requested and keeps only one playing", () => {
    const { container } = render(<PennyGallery />);
    const animations = () => container.querySelectorAll('img[src*="/rigs/"]:not([src*="-still.svg"])');
    expect(animations()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Play a little wave" }));
    expect(animations()).toHaveLength(1);
    const first = animations()[0].getAttribute("src");
    fireEvent.click(screen.getByRole("button", { name: "Play a little wave" }));
    expect(animations()[0].getAttribute("src")).not.toBe(first);
    fireEvent.click(screen.getByRole("button", { name: "Play space zoomies" }));
    expect(animations()).toHaveLength(1);
    expect(animations()[0].getAttribute("src")).toContain("zoomies.svg");
    fireEvent.click(screen.getByRole("button", { name: "Keep all still" }));
    expect(animations()).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Animation format"), { target: { value: "webp" } });
    fireEvent.click(screen.getByRole("button", { name: "Play a little wave" }));
    expect(animations()).toHaveLength(0);
    expect(container.querySelector('img[src*="hello.webp"]')).toBeTruthy();
  });
});
