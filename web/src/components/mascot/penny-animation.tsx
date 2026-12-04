import type { PennyAnimationPose } from "./penny-animations";

type Props = {
  format?: "svg" | "webp";
  pose: PennyAnimationPose;
  size: number;
  height?: number;
  className?: string;
  priority?: boolean;
  animate?: boolean;
  // Only the review gallery uses this to explicitly replay a finite animation.
  replay?: number;
};

// Decorative art only. No JS animation runtime, timers, data reads or writes.
// SVG rigs use high-resolution artwork layers with short finite CSS motions.
// WebP remains explicitly selectable for comparison/rollback. No inline SVG.
export function PennyAnimation({ pose, size, height = size, className, priority = false, animate = true, replay, format = "svg" }: Props) {
  const base = `/mascot/astro-pig/animations/${pose}`;
  // Small Penny uses a 256px export for crisp 128px Retina rendering.
  // Welcome's larger art can select the original 512px export; icons never
  // request that larger file. The browser chooses using the actual slot size.
  const hero = size > 128 && (pose === "hello" || pose === "proud");
  const play = replay === undefined ? "" : `?play=${replay}`;
  // Up to 128 CSS px (Learn's avatar, the thinking Penny, the gallery) the
  // small rig is enough: its layers are 256 px, about 65 KB instead of 920 KB,
  // and look the same at 3x (scripts/shrink-penny-rigs.py). Larger slots
  // (welcome) keep the full 1024 px layers.
  const rig = size <= 128 ? "rigs/sm" : "rigs";
  const svg = `/mascot/astro-pig/${rig}/${pose}.svg${play}`;
  const still = `${base}-still.png`;
  const stillSet = hero ? `${still} 256w, ${base}-still@2x.png 512w` : undefined;
  return (
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcSet={stillSet ?? still} sizes={hero ? `${size}px` : undefined} />
      <img
        src={animate ? (format === "svg" ? svg : `${base}.webp${play}`) : still}
        srcSet={hero ? (animate ? (format === "webp" ? `${base}.webp${play} 256w, ${base}@2x.webp${play} 512w` : undefined) : stillSet) : undefined}
        sizes={hero ? `${size}px` : undefined}
        width={size}
        height={height}
        alt=""
        className={className}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
      />
    </picture>
  );
}
