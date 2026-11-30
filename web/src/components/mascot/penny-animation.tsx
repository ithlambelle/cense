import type { PennyAnimationPose } from "./penny-animations";

type Props = {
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
// Each WebP plays once (~2.4s), then holds its last frame. Reading stays calm.
export function PennyAnimation({ pose, size, height = size, className, priority = false, animate = true, replay }: Props) {
  const base = `/mascot/astro-pig/animations/${pose}`;
  return (
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcSet={`${base}-still.png`} />
      <img
        src={animate ? `${base}.webp${replay === undefined ? "" : `?play=${replay}`}` : `${base}-still.png`}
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
