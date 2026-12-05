import Calculator from "@gravity-ui/icons/Calculator";
import ChevronRight from "@gravity-ui/icons/ChevronRight";
import CreditCard from "@gravity-ui/icons/CreditCard";
import GraduationCap from "@gravity-ui/icons/GraduationCap";
import Sack from "@gravity-ui/icons/Sack";
import Link from "next/link";
import type { ComponentType, SVGProps } from "react";

import { PennyComposer } from "@/components/learn/penny-composer";
import { PennyAnimation } from "@/components/mascot/penny-animation";
import { MascotStill } from "@/components/mascot/mascot";
import { BottomNav, NAV_LAYER } from "@/components/ui/bottom-nav";
import { choiceCardClass } from "@/components/ui/choice-card";
import { findAnswer, PENNY_TOPICS, STARTER_IDS, type PennyTopic } from "@/lib/penny/answers";
import { PENNY_COPY } from "@/lib/penny/copy";
import { learnTopicPath, pennyPath } from "@/lib/routes";

// Each topic's Gravity icon, from the hub frame (144:3093).
const TOPIC_ICONS: Record<PennyTopic, ComponentType<SVGProps<SVGSVGElement>>> = {
  credit: CreditCard,
  budgeting: Calculator,
  saving: Sack,
  "student-loans": GraduationCap,
};

// Learn (Flow 5 step 1, 144:3059; C18): Penny's card with the two starter
// questions and a field to type one, then the four topics. Everything here
// that looks tappable leads somewhere real, so the field shows only when the
// server can answer typed questions (canType: ANTHROPIC_API_KEY is set). The
// frame's "Credit basics" progress card waits for lessons (C22), which are
// not built yet.
export function LearnHub({ canType, animatedPenny = false }: { canType: boolean; animatedPenny?: boolean }) {
  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <header className="box-content flex h-12 items-center px-6 pt-8">
          <h1 className="font-heading text-h3 font-medium text-navy">Learn</h1>
        </header>
        <main className="stagger flex flex-1 flex-col gap-5 p-6">
          <section aria-labelledby="penny-card" className="flex flex-col gap-3 rounded-card bg-violet p-5">
            <div className="flex items-start gap-3">
              {/* Penny, the astro pig since #42, in the frame's Off-white circle. */}
              <div className="flex size-[67px] shrink-0 items-center justify-center overflow-hidden rounded-pill bg-off-white">
                {animatedPenny ? <PennyAnimation pose="hello" size={60} /> : <MascotStill pose="happy" size={60} />}
              </div>
              <div className="flex flex-col text-white">
                <h2 id="penny-card" className="font-heading text-[16px] leading-[23px] font-medium">
                  {PENNY_COPY.greetingTitle}
                </h2>
                <p className="text-body-s">{canType ? PENNY_COPY.greeting : PENNY_COPY.greetingTapOnly}</p>
              </div>
            </div>
            <ul className="flex flex-col gap-3">
              {STARTER_IDS.map((id) => {
                const starter = findAnswer(id);
                if (!starter) return null;
                return (
                  <li key={id}>
                    <Link href={pennyPath(id, "learn")} className={choiceCardClass()}>
                      {starter.question}
                    </Link>
                  </li>
                );
              })}
            </ul>
            {canType ? <PennyComposer variant="learn" /> : null}
          </section>

          <section aria-labelledby="browse-topics" className="flex flex-col gap-5">
            <h2 id="browse-topics" className="font-heading text-[16px] leading-[23px] font-medium text-navy">
              Browse by topic
            </h2>
            <ul className="grid grid-cols-2 gap-3">
              {PENNY_TOPICS.map((topic) => {
                const Icon = TOPIC_ICONS[topic.slug];
                return (
                  <li key={topic.slug}>
                    {/* Light Blue at 50% (accent/tint), as in the frame (371:11100). */}
                    <Link
                      href={learnTopicPath(topic.slug)}
                      className="flex min-h-14 items-center gap-2.5 rounded-[20px] bg-light-blue/50 py-2 pr-3 pl-3.5 text-body-s font-medium text-navy transition-colors hover:bg-light-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:active:scale-[0.98]"
                    >
                      <Icon aria-hidden="true" width={20} height={20} className="shrink-0 text-violet" />
                      <span className="flex-1 leading-[18px]">{topic.label}</span>
                      <ChevronRight aria-hidden="true" width={16} height={16} className="shrink-0 text-violet" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </main>
        <div className={NAV_LAYER}>
          <BottomNav />
        </div>
      </div>
    </div>
  );
}
