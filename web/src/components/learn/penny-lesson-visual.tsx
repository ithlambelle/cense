"use client";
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
// Only a known, checked answer gets its matching visual. No illustrations
// are inferred for model-generated text, failures or crisis responses.
export function PennyLessonVisual({ answerId }: { answerId: string }) {
  const [replay, setReplay] = useState(0);
  const lesson = LESSONS[answerId];
  if (!lesson) return null;
  return <details className="w-full max-w-[302px] rounded-[20px] border border-hairline bg-white p-4">
    <summary className="min-h-11 cursor-pointer content-center text-body-s font-semibold">{lesson.title}</summary>
    {answerId === "credit-limit-utilization" ? <figure className="py-3">
      <svg role="img" aria-label="Example credit limit: 20 percent used and 80 percent available" viewBox="0 0 240 36" className="w-full">
        <rect x="0" y="4" width="240" height="28" rx="8" className="fill-violet/15" />
        <rect x="0" y="4" width="48" height="28" rx="8" className="fill-violet" />
      </svg>
      <figcaption className="text-caption">Example: $200 used out of a $1,000 limit</figcaption>
    </figure> : null}
    <ol key={replay} className="flex flex-col gap-3 py-3 text-body-s">
      {lesson.steps.map((step, index) => <li key={step} className={styles.step} style={{ animationDelay: `${index * 160}ms` }}><span aria-hidden="true" className="mr-2 inline-flex size-6 items-center justify-center rounded-full bg-light-blue">{index + 1}</span>{step}</li>)}
    </ol>
    <p className="text-caption text-indigo-black/70">{lesson.note}</p>
    <button type="button" className="min-h-11 text-body-s text-violet underline" onClick={() => setReplay(value => value + 1)}>Replay the steps</button>
  </details>;
}
