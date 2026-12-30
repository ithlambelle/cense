"use client"

import Image from "next/image"
import Link, { useLinkStatus } from "next/link"
import { usePathname } from "next/navigation"

import { LegacyBottomNav } from "@/components/legacy/bottom-nav-three-tab"
import { useTyping } from "@/components/ui/use-typing"
import { ROUTES } from "@/lib/routes"
import { type NavLook, UI_VERSION } from "@/lib/ui-version"
import { cn } from "@/lib/utils"

// Bottom nav · 5 tabs, the Design System component (Figma 770:1029, values from
// get_design_context on each Active variant; Niki proposed it and Ben approved
// it on Nov 16): Home, Cards, Penny, Calendar, Profile.
//
// Shown on the signed-in app screens, including the quiz, results and the
// denial guide (Ben, 2026-10-17), and on the card pages when signed in. The
// sign-in screens, password reset, and the not-found and error pages leave it
// out.
//
// Icons only, as drawn (Ben, Nov 21: "I like the current design"): every tab
// still has a name a screen reader says, and the current one is marked with
// aria-current. Active icons are Light Blue, the others white at 70%, the
// frames' own 32px glyphs (Nav tab, icon only, 687:161). Penny sits in the
// center: the star Penny on her backdrop, or, on the Penny tab, the winking
// Penny in a Light Blue ring. The Penny tab opens Learn and Ask Penny (Ben,
// Nov 21; he noted it may read as education being the center of the app, to
// revisit). Profile opens Your account, as the avatar on Home does.
//
// The archived three-tab bar (components/legacy/) is drawn instead when
// UI_VERSION.nav is "legacy" (lib/ui-version.ts).

type Tab = { href: string; label: string; icon: "home" | "cards" | "penny" | "calendar" | "profile" }

const TABS: readonly Tab[] = [
  { href: ROUTES.home, label: "Home", icon: "home" },
  { href: ROUTES.cards, label: "Cards", icon: "cards" },
  { href: ROUTES.learn, label: "Penny", icon: "penny" },
  { href: ROUTES.calendar, label: "Calendar", icon: "calendar" },
  { href: ROUTES.settings, label: "Profile", icon: "profile" },
]

// The frame's 90: 12 above the tabs, the 53px tabs, 25 below, or the safe area
// when a phone's home indicator needs more.
const NAV_HEIGHT = "box-content h-[53px] pt-3 pb-[max(1.5625rem,env(safe-area-inset-bottom))]"

// The layer every screen puts the bar in. The bar sits above anything a screen
// raises (the results card's buttons are z-1, so a tap there never opens the
// card behind them, Dec 1), below a sheet (z-40) and the approval confetti
// (z-50). A sticky box makes its own layer, so the z-index has to be on the
// box: one on the bar inside it would not reach the page.
export const NAV_LAYER = "sticky bottom-0 z-30"

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

// The other look's art, drawn invisible and fetched at low priority, so it is
// already in the browser when the tab changes. Without it the newly current
// and newly left icons were blank for a round trip (0.6 s on a phone, Dec 8).
// Each preload uses the same file, size and sizes as the image it stands in
// for, so the browser asks for the very same file.
const PRELOAD = "pointer-events-none absolute size-px opacity-0"
const WINK = { src: "/nav/penny-wink.png", width: 722, height: 616, sizes: "79px" } as const
const STAR = { src: "/nav/penny-star.png", width: 747, height: 896, sizes: "52px" } as const

// The Penny tab's art (Tab / Penny, 770:907 and 770:963). Inactive: the star
// Penny (52 by 62, 8px above the circle) over her 47px Off-white backdrop.
// Active: the winking Penny in a 52px Off-white circle with a 3px Light Blue
// ring, cropped as the frame crops her. While her screen loads, a band of the
// light (TabIcon) shows around the circle or the backdrop.
function PennyArt({ active, pending }: { active: boolean; pending: boolean }) {
  const light = (position: string) =>
    pending ? <span aria-hidden="true" data-slot="bottom-nav-pending" className={cn("absolute rounded-pill animate-nav-pending", position)} /> : null
  if (active) {
    return (
      <span className="relative size-[52px]">
        {light("-inset-[3px]")}
        <span className="absolute inset-0 overflow-hidden rounded-pill border-3 border-light-blue bg-off-white">
          <Image {...WINK} alt="" className="absolute top-[-12.94%] left-[-3.03%] h-[129.36%] w-[151.52%] max-w-none" />
        </span>
        <Image {...STAR} alt="" fetchPriority="low" data-preload="" className={PRELOAD} />
        <Image src="/nav/penny-backdrop.svg" alt="" width={47} height={47} fetchPriority="low" data-preload="" className={PRELOAD} />
      </span>
    )
  }
  return (
    <span className="relative size-[52px]">
      {/* A 55px pill centred on the 47px backdrop: a 4px band. */}
      {light("top-[1.7px] left-[-1.5px] size-[55px]")}
      <Image src="/nav/penny-backdrop.svg" alt="" width={47} height={47} className="absolute top-[5.7px] left-[2.5px]" />
      <Image {...STAR} alt="" className="pointer-events-none absolute top-[-8px] left-0 h-[62px] w-[52px] max-w-none object-contain" />
      <Image {...WINK} alt="" fetchPriority="low" data-preload="" className={PRELOAD} />
    </span>
  )
}

// From the tap until the tab's screen arrives (1.3 to 1.7 s on a phone, load
// speed audit, Dec 7), the tapped tab's own pill, the 48px circle its hover
// lights at 5%, fills with white and breathes, so a tap never looks missed.
// Nothing shows for the first 120ms (animate-nav-pending), so a fast screen
// never flickers. Next sets `pending` for the tapped link only, and clears it
// when the screen arrives or another tap replaces it. Tapping the current tab
// reloads its data, and lights it too.
function TabIcon({ tab, active }: { tab: Tab; active: boolean }) {
  const { pending } = useLinkStatus()
  if (tab.icon === "penny") return <PennyArt active={active} pending={pending} />
  return (
    <span
      aria-hidden="true"
      data-slot={pending ? "bottom-nav-pending" : undefined}
      className={cn(
        "relative flex size-12 items-center justify-center rounded-pill transition-colors duration-200",
        pending ? "animate-nav-pending" : !active && "group-hover:bg-white/5"
      )}
    >
      <Image src={`/nav/${tab.icon}-${active ? "active" : "inactive"}.svg`} alt="" width={32} height={32} />
      <Image src={`/nav/${tab.icon}-${active ? "inactive" : "active"}.svg`} alt="" width={32} height={32} fetchPriority="low" data-preload="" className={PRELOAD} />
    </span>
  )
}

function FiveTabNav() {
  // usePathname can return null outside the App Router (Next docs), so no tab is active then.
  const pathname = usePathname() ?? ""
  const typing = useTyping()

  // Always on screen (Apple's tab bar guidance: hiding it makes people lose
  // their place), except while the student is typing, when the keyboard needs
  // the room. Fixed to the bottom of the viewport (G2); the placeholder keeps
  // the bar's height in the page, so the last of the content scrolls clear of
  // it. z-30 (NAV_LAYER) for the screens that render it without the layer box.
  return (
    <>
      <div aria-hidden="true" hidden={typing} data-slot="bottom-nav-space" className={NAV_HEIGHT} />
      <nav
        aria-label="Main"
        hidden={typing}
        className={cn(NAV_HEIGHT, "fixed inset-x-0 bottom-0 z-30 flex justify-center overflow-hidden bg-navy")}
      >
        <div className="relative flex w-full max-w-phone">
          {/* The frame's star layer (770:890) at its drawn size, 18px in on a 390 phone.
              The file stretches to any box, so a fixed size keeps the stars round
              on a narrower phone, where their edges are cut off instead. A
              background inside a bar-wide box, not an image 353px wide, so on a
              320 phone nothing runs past the screen's edge: the box crops the
              stars itself. calc(50% - 0.5px) puts their left edge at 50% - 177px,
              where the image sat. */}
          <div
            aria-hidden="true"
            data-slot="bottom-nav-stars"
            className="pointer-events-none absolute inset-x-0 -top-3 h-[90px] bg-[url(/nav/stars.svg)] bg-size-[353px_90px] bg-position-[calc(50%-0.5px)_0] bg-no-repeat"
          />
          <ul className="relative flex w-full items-center px-[13px]">
            {TABS.map((tab) => {
              const active = isActive(pathname, tab.href)
              return (
                <li key={tab.href} className="flex flex-1 justify-center">
                  <Link
                    href={tab.href}
                    aria-label={tab.label}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group flex w-full items-center justify-center rounded-input transition-[scale] duration-200 motion-safe:active:scale-95 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white",
                      // The Penny tab is 67 tall in the frame (59 when active)
                      // and clips the star at its top, as drawn.
                      tab.icon === "penny" ? cn("overflow-hidden", active ? "h-[59px]" : "h-[67px]") : "h-[53px]"
                    )}
                  >
                    <TabIcon tab={tab} active={active} />
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      </nav>
    </>
  )
}

function BottomNav({ look = UI_VERSION.nav }: { look?: NavLook }) {
  return look === "legacy" ? <LegacyBottomNav /> : <FiveTabNav />
}

export { BottomNav }
