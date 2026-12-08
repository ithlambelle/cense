// Created with Claude Code (2026-12-08). "Button / Answer pair" (Figma
// gPofkJWVZ2wUWyF9SfHW6O, 270:2131): "Two-way answer for in-app decisions.
// Secondary (white/off-white) left, primary (violet) right." Each half is 52
// tall, radius 14, 10 apart, Inter Semi Bold 16: off-white with a violet label
// on the left, violet with a white label on the right. Built on Button, so
// pending, focus and pressed states match every other button.
import { Button } from "@/components/ui/button";

type Side = { label: string; pending?: boolean; onClick: () => void };

const HALF = "h-[52px] w-auto min-w-0 flex-1 justify-center rounded-[14px] px-3 text-button-s";

export function AnswerPair({ secondary, primary, ...group }: { secondary: Side; primary: Side } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div role="group" {...group} className="flex gap-2.5">
      <Button type="button" variant="secondary" pending={secondary.pending} onClick={secondary.onClick} className={`${HALF} bg-off-white hover:bg-selected-outline/40`}>
        {secondary.label}
      </Button>
      <Button type="button" chevron={false} pending={primary.pending} onClick={primary.onClick} className={HALF}>
        {primary.label}
      </Button>
    </div>
  );
}
