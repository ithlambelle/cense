// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { Sheet } from "@/components/ui/sheet"

// A Sheet with the button that opens it, as every screen uses it. `locked`
// stands for a screen that refuses to close while it saves.
function Screen({ locked = false }: { locked?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Sheet open={open} onOpenChange={(next) => (locked && !next ? undefined : setOpen(next))} title="Spent in November" description="Tap a payment.">
        <button type="button">Store</button>
      </Sheet>
    </>
  )
}

async function opened(props?: { locked?: boolean }) {
  render(<Screen {...props} />)
  screen.getByRole("button", { name: "Open" }).focus()
  tap(screen.getByRole("button", { name: "Open" }))
  return screen.findByRole("dialog", { name: "Spent in November" })
}

// A press and its click, as a finger or a mouse sends them.
function tap(element: Element) {
  fireEvent.pointerDown(element, { pointerType: "mouse", button: 0 })
  fireEvent.mouseDown(element, { button: 0 })
  fireEvent.pointerUp(element, { pointerType: "mouse", button: 0 })
  fireEvent.mouseUp(element, { button: 0 })
  fireEvent.click(element, { button: 0 })
}

const scrolledTo = (y: number) => vi.spyOn(window, "scrollY", "get").mockReturnValue(y)

afterEach(() => {
  vi.restoreAllMocks()
  document.body.style.paddingBottom = ""
})

describe("Sheet", () => {
  it("closes with the X and hands focus back to the button that opened it", async () => {
    await opened()
    tap(screen.getByRole("button", { name: "Close" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open" })))
  })

  it("closes with Escape and with a tap outside, and stays open for a tap inside", async () => {
    const dialog = await opened()
    tap(screen.getByRole("button", { name: "Store" }))
    expect(screen.queryByRole("dialog")).not.toBeNull()
    fireEvent.keyDown(document.body, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    tap(screen.getByRole("button", { name: "Open" }))
    const outside = (await screen.findByRole("dialog")).parentElement!
    expect(outside).not.toBe(dialog)
    tap(outside)
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("stays open when the screen says it cannot close yet", async () => {
    await opened({ locked: true })
    tap(screen.getByRole("button", { name: "Close" }))
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(screen.queryByRole("dialog")).not.toBeNull()
  })

  // The X must be reachable however far a long list is scrolled.
  it("keeps the title and the X out of the part that scrolls", async () => {
    await opened()
    const scroller = screen.getByRole("button", { name: "Store" }).closest(".overflow-y-auto")!
    expect(scroller.textContent).toContain("Tap a payment.")
    expect(scroller.contains(screen.getByRole("button", { name: "Close" }))).toBe(false)
    expect(scroller.contains(screen.getByRole("heading", { name: "Spent in November" }))).toBe(false)
  })

  it("gives a scrolled page more room below while it is open, and takes it back", async () => {
    scrolledTo(570)
    await opened()
    expect(document.body.style.paddingBottom).toBe("8rem")
    tap(screen.getByRole("button", { name: "Close" }))
    await waitFor(() => expect(document.body.style.paddingBottom).toBe(""))
  })

  it("leaves a page that has not been scrolled alone", async () => {
    scrolledTo(0)
    await opened()
    expect(document.body.style.paddingBottom).toBe("")
  })
})
