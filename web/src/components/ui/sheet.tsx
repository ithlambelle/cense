"use client"

import { Drawer } from "@base-ui/react/drawer"
import Xmark from "@gravity-ui/icons/Xmark"
import { type ReactNode, type RefObject, useLayoutEffect } from "react"

import { cn } from "@/lib/utils"

type SheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  // A frame whose sheet title is smaller than the hand-off sheets' (Updates' snooze sheet).
  titleClassName?: string
  children: ReactNode
  // Where focus goes when the sheet closes. Base UI returns it to the element
  // that was focused before, but iOS Safari does not focus a button on tap,
  // so a tap-opened sheet would hand focus to the page (phone walk, Dec 8).
  finalFocus?: RefObject<HTMLElement | null>
}

// On an iPhone, in the browser that opens inside another app, a sheet opened
// from the very end of a page was drawn in one place and tapped in another:
// taps landed about 60px low, so the X and the page behind it never closed it
// (Dec 30). Pages that were not at their end were fine, so an open sheet gives
// the page more room below. It is off screen and nothing moves. A page that
// has not been scrolled is left alone: it may stretch to fill the screen.
function useRoomBelowThePage(open: boolean) {
  useLayoutEffect(() => {
    if (!open || window.scrollY <= 0) return
    const { style } = document.body
    const before = style.paddingBottom
    style.paddingBottom = "8rem"
    return () => {
      style.paddingBottom = before
    }
  }, [open])
}

// A bottom sheet for a step that needs the student's attention. It closes with
// the X, a swipe down, a tap outside or Escape. The title and the X stay put
// while a long list scrolls. Base UI's Drawer traps focus and returns it to
// the control that opened the sheet.
function Sheet({ open, onOpenChange, title, description, titleClassName, finalFocus, children }: SheetProps) {
  useRoomBelowThePage(open)
  return (
    <Drawer.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <Drawer.Portal>
        <Drawer.Backdrop className="fixed inset-0 z-40 bg-indigo-black/40 opacity-[calc(1-var(--drawer-swipe-progress))] transition-opacity duration-300 motion-reduce:transition-none data-ending-style:opacity-0 data-starting-style:opacity-0 data-swiping:duration-0" />
        {/* Keeps a typed amount, and the title and X, in view above the keyboard. */}
        <Drawer.VirtualKeyboardProvider>
          <Drawer.Viewport className="fixed inset-0 z-40 flex items-end justify-center">
            {/* The white tail below covers the gap when the sheet is pulled up. */}
            <Drawer.Popup
              finalFocus={finalFocus}
              className="relative flex max-h-[90dvh] w-full max-w-phone flex-col rounded-t-[22px] bg-white outline-none [transform:translateY(var(--drawer-swipe-movement-y,0px))] transition-transform duration-300 ease-out after:absolute after:inset-x-0 after:top-full after:h-12 after:bg-white motion-reduce:transition-none data-ending-style:[transform:translateY(100%)] data-starting-style:[transform:translateY(100%)] data-swiping:duration-0 data-swiping:select-none"
            >
              <div aria-hidden="true" className="absolute top-2 left-1/2 h-1 w-9 -translate-x-1/2 rounded-pill bg-indigo-black/20" />
              <div className="flex shrink-0 items-start justify-between gap-3 px-6 pt-6">
                <Drawer.Title className={cn("font-heading text-h3 font-medium text-navy", titleClassName)}>{title}</Drawer.Title>
                <Drawer.Close
                  aria-label="Close"
                  className="-mt-2 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-pill text-indigo-black hover:bg-off-white focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <Xmark aria-hidden="true" width={22} height={22} />
                </Drawer.Close>
              </div>
              <Drawer.Content className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-6 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                {description ? <Drawer.Description className="text-body-m text-indigo-black">{description}</Drawer.Description> : null}
                {children}
              </Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.VirtualKeyboardProvider>
      </Drawer.Portal>
    </Drawer.Root>
  )
}

export { Sheet }
