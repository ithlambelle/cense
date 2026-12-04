"use client";

import { useState } from "react";

import { PennyAnimation } from "@/components/mascot/penny-animation";
import { PENNY_ANIMATIONS, type PennyAnimationPose } from "@/components/mascot/penny-animations";
import { buttonVariants } from "@/components/ui/button";

// Pure visual review: no login, bank, recommendation or analytics calls.
// Only the explicitly selected animation loads; the other tiles stay still.
export function PennyGallery() {
  const [format, setFormat] = useState<"svg" | "webp">("svg");
  const [playing, setPlaying] = useState<{ pose: PennyAnimationPose; replay: number } | null>(null);
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-5 p-6 text-navy">
      <h1 className="font-heading text-h3 font-medium">More moments with Penny</h1>
      <p>Pick a motion to play it once. Each lasts under 3 seconds. Reduced-motion settings keep Penny still.</p>
      <div className="flex flex-wrap gap-3">
        <label className="flex min-h-11 items-center gap-2">Animation format
          <select className="rounded-card border border-hairline bg-white p-3" value={format} onChange={event => { setFormat(event.target.value as "svg" | "webp"); setPlaying(null); }}>
            <option value="svg">SVG rig (sharper)</option><option value="webp">WebP export (previous)</option>
          </select>
        </label>
        <button type="button" className={buttonVariants({ variant: "outline" })} onClick={() => setPlaying(null)}>Keep all still</button>
      </div>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(Object.entries(PENNY_ANIMATIONS) as [PennyAnimationPose, (typeof PENNY_ANIMATIONS)[PennyAnimationPose]][]).map(([pose, animation]) => (
          <li key={pose} className="flex flex-col items-center gap-3 rounded-card bg-light-blue/30 p-4">
            <PennyAnimation format={format} key={`${format}-${pose}-${playing?.pose === pose ? playing.replay : "still"}`} pose={pose} size={128}
              animate={playing?.pose === pose} replay={playing?.pose === pose ? playing.replay : undefined} />
            <h2 className="font-heading text-h6 font-medium">{animation.label}</h2>
            <button type="button" className={buttonVariants({ variant: "outline" })}
              onClick={() => setPlaying(current => ({ pose, replay: (current?.replay ?? 0) + 1 }))}
              aria-label={`Play ${animation.label.toLowerCase()}`}>Play once</button>
          </li>
        ))}
      </ul>
      <p className="text-body-s">Artwork by culuoart. Welcome and Learn integration is separately controlled by CENSE_PENNY_ANIMATIONS; this gallery does not change that setting.</p>
    </main>
  );
}
