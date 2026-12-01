"use client";
import Image from "next/image";
import { useState } from "react";
import styles from "./penny-lesson-visual.module.css";
const LESSONS: Record<string, { title: string; steps: string[]; note: string }> = {
  "student-budget": { title: "See a budget take shape", steps: ["Money in", "Plan needs and wants", "Set aside savings", "See what remains"], note: "Illustration only. Your own amounts and priorities determine your plan." },
  "fixed-vs-variable": { title: "Two kinds of spending", steps: ["Fixed: a regular rent payment", "Variable: groceries can change", "Review both in your budget"], note: "A variable expense does not need one invented due date." },
  "needs-vs-wants": { title: "Sort, then decide", steps: ["Needs: essentials for you", "Wants: optional extras", "Your situation sets the boundary"], note: "Examples are not a judgment about your spending." },
  "credit-limit-utilization": { title: "Utilization, in one example", steps: ["Example credit limit: $1,000", "Example balance used: $200", "$200 ÷ $1,000 × 100 = 20%"], note: "Illustration only, not your balance or a guaranteed score outcome." },
  "secured-card": { title: "A deposit is separate from purchases", steps: ["Deposit goes to the issuer", "Purchases create a card balance", "You still pay a monthly card bill"], note: "Cense does not collect your deposit. Refund conditions depend on the issuer." },
  "avoid-interest": { title: "Follow the statement", steps: ["Read the statement balance", "Check the payment due date", "Pay the statement balance in full"], note: "For eligible purchases when a grace period applies. Cash advances and carried balances can work differently; read the answer and issuer terms." },
  "emergency-fund": { title: "Build a buffer over time", steps: ["Choose an amount you can afford", "Make a real contribution", "Keep it available for surprises"], note: "A planned saving amount is not money already saved." },
  "automatic-saving": { title: "Plan before automating", steps: ["Choose an affordable amount", "Check the timing of your income", "Set up transfers at your bank"], note: "This illustration does not schedule or move money." },
};
const ART_DESCRIPTIONS: Record<string, string> = {
  "student-budget": "Penny sorts income coins into three groups: housing and groceries, fun spending, and a savings jar.",
  "fixed-vs-variable": "Penny compares a house with repeating payments and groceries with varying amounts of coins.",
  "needs-vs-wants": "Penny considers essentials such as housing, food and transit alongside optional headphones, games and a cafe drink.",
  "credit-limit-utilization": "Penny demonstrates one filled compartment and four empty compartments, representing one fifth of a credit limit.",
  "secured-card": "Penny views a deposit held separately under a locked glass dome, next to a credit card, purchases and a monthly statement.",
  "avoid-interest": "Penny reviews a statement balance with a magnifying glass beside a highlighted calendar date and coins prepared for payment.",
  "emergency-fund": "Penny adds a coin to a partly filled savings jar under an umbrella, with a bicycle repair nearby.",
  "automatic-saving": "Penny plans savings using an income envelope, a calendar and a savings jar at a moon desk."
};
// Art is attached only to its known checked answer. It never depicts a
// student's actual finances or gets inferred from a model-generated answer.
export function PennyLessonVisual({ answerId }: { answerId: string }) {
  const [replay, setReplay] = useState(0);
  const lesson = LESSONS[answerId];
  if (!lesson) return null;
  const art = `/illustrations/penny-lessons/${answerId}.png`;
  return <section aria-label={lesson.title} className="w-full max-w-[302px] overflow-hidden rounded-[20px] border border-hairline bg-white">
    <figure>
      <a href={art} target="_blank" rel="noopener noreferrer" aria-label={`Open full-size illustration: ${lesson.title}`} className="block focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-violet">
        <Image src={art} alt={ART_DESCRIPTIONS[answerId]} width={1536} height={1024} sizes="(max-width: 420px) 80vw, 302px" className="h-auto w-full" />
      </a>
      <figcaption className="px-4 pt-3 text-body-s font-semibold">{lesson.title}</figcaption>
    </figure>
    <details className="px-4 pb-4">
      <summary className="min-h-11 cursor-pointer content-center text-body-s text-violet">Explore the explanation</summary>
      {answerId === "credit-limit-utilization" ? <figure className="py-3">
        <svg role="img" aria-label="Example credit limit: 20 percent used and 80 percent available" viewBox="0 0 240 36" className="w-full">
          <rect x="0" y="4" width="240" height="28" rx="8" fill="#e4dff4" />
          <rect x="0" y="4" width="48" height="28" rx="8" fill="#6d45b8" />
        </svg>
        <figcaption className="text-caption">Example: $200 used out of a $1,000 limit</figcaption>
      </figure> : null}
      <ol key={replay} className="flex flex-col gap-3 py-3 text-body-s">
        {lesson.steps.map((step, index) => <li key={step} className={styles.step} style={{ animationDelay: `${index * 160}ms` }}><span aria-hidden="true" className="mr-2 inline-flex size-6 items-center justify-center rounded-full bg-light-blue">{index + 1}</span>{step}</li>)}
      </ol>
      <p className="text-caption text-indigo-black/70">{lesson.note}</p>
      <button type="button" className="min-h-11 text-body-s text-violet underline" onClick={() => setReplay(value => value + 1)}>Replay the steps</button>
    </details>
  </section>;
}
