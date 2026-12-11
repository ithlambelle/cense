import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Mascot } from "@/components/mascot/mascot";
import { ROUTES } from "@/lib/routes";

import styles from "./welcome-screen.module.css";

type Star = { kind: "star" | "sparkle"; x: number; y: number; size: number; rotate?: number };

// Positions from Figma 397:1505 (a 390 by 844 frame), as percentages so the
// field keeps its shape on any phone. Amber stars and off-white sparkles are
// one shape each, drawn at the sizes in the frame.
const STARS: Star[] = [
  { kind: "sparkle", x: 15, y: 388, size: 13 },
  { kind: "sparkle", x: 318, y: 481, size: 13 },
  { kind: "sparkle", x: 93, y: 249, size: 22 },
  { kind: "sparkle", x: 289, y: 64, size: 21 },
  { kind: "sparkle", x: 5, y: 31, size: 13 },
  { kind: "sparkle", x: 323, y: 205, size: 13 },
  { kind: "sparkle", x: 7, y: 764, size: 13 },
  { kind: "sparkle", x: 289, y: 575, size: 21 },
  { kind: "sparkle", x: 79, y: 617, size: 13 },
  { kind: "sparkle", x: 280, y: 665, size: 13 },
  { kind: "sparkle", x: 366, y: 310, size: 13 },
  { kind: "sparkle", x: 186, y: 160, size: 13 },
  { kind: "sparkle", x: 51, y: 144, size: 13 },
  { kind: "sparkle", x: 144, y: 60, size: 13 },
  { kind: "sparkle", x: 151, y: 566, size: 13 },
  { kind: "star", x: 289, y: 323, size: 28, rotate: 17.75 },
  { kind: "star", x: 64, y: 426, size: 23, rotate: 17.75 },
  { kind: "star", x: 316, y: 630, size: 23, rotate: 17.75 },
  { kind: "star", x: 59, y: 68, size: 36, rotate: 17.75 },
  { kind: "star", x: 254, y: 146, size: 17, rotate: 17.75 },
  { kind: "star", x: 45, y: 639, size: 28, rotate: 17.75 },
  { kind: "star", x: 343, y: 512, size: 23, rotate: 17.75 },
  { kind: "star", x: 184, y: 518, size: 18, rotate: 17.75 },
  { kind: "star", x: 291, y: 16, size: 23, rotate: 17.75 },
];

// What Cense does for every visitor, in one line under the headline. Safe to
// spend is left out on purpose: it needs a linked bank, which not every
// student can do yet.
export const WELCOME_LINE = "Find a first credit card that fits you. Free for students.";

// The first screen a new visitor sees (Figma 397:1505).
export function WelcomeScreen() {
  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <main className="relative flex w-full max-w-phone flex-col overflow-hidden px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {STARS.map((star, index) => (
            <span
              key={`${star.x}-${star.y}`}
              className={styles.starFloat}
              style={{
                left: `${(star.x / 390) * 100}%`,
                top: `${(star.y / 844) * 100}%`,
                animationDelay: `-${(index % 7) * 0.8}s`,
                animationDuration: `${5 + (index % 4)}s`,
              }}
            >
              <Image
                src={star.kind === "star" ? "/decor/star-large.svg" : "/decor/sparkle.svg"}
                alt=""
                width={star.size}
                height={star.size}
                className={star.kind === "star" ? styles.goldStar : styles.sparkle}
                style={{
                  height: "auto",
                  "--star-rotation": `${star.rotate ?? 0}deg`,
                  animationDelay: `-${(index % 9) * 0.55}s`,
                  animationDuration: `${3.2 + (index % 5) * 0.55}s`,
                } as CSSProperties}
              />
            </span>
          ))}
        </div>

        {/* The frame places the mascot 247px down an 844px screen (29.3%). */}
        <div className="relative flex flex-1 flex-col items-center gap-5 pt-[29.3dvh]">
          <Mascot pose="happy" size={157} priority />
          <h1 className="px-[61px] text-center font-heading text-h3 font-medium text-navy">
            Let’s make
            <br />
            Cense of money.
          </h1>
          {/* Not in the frame (Ben, Dec 9): two visitors in usability sessions
              could not tell what Cense was for. Proposed to design. */}
          <p className="-mt-2 max-w-[19rem] text-center text-body-m text-balance text-indigo-black">{WELCOME_LINE}</p>
        </div>

        <div className="relative flex flex-col gap-2.5 pt-6">
          <Link href={ROUTES.signUp} className={buttonVariants({ chevron: false })}>
            Get started
          </Link>
          <Link href={ROUTES.signIn} className={buttonVariants({ variant: "navyOutline" })}>
            I already have an account
          </Link>
          {/* Not in the frame: Ben's MVP1 flow starts with browsing cards. Proposed to design. */}
          <Link
            href={ROUTES.cards}
            className="min-h-6 content-center self-center text-body-s text-violet underline underline-offset-2 hover:text-violet-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Browse cards
          </Link>
        </div>
      </main>
    </div>
  );
}
