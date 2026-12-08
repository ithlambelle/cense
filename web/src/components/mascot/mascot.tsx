import Image from "next/image";

import { cn } from "@/lib/utils";

import styles from "./mascot.module.css";

type MascotPose = "happy" | "idle" | "sad" | "swim";

type MascotProps = {
  pose: MascotPose;
  size: number;
  className?: string;
  priority?: boolean;
};

// The artist's own rigs (astro-pigs pack, svg/; standing for happy, idle and
// sad, floating for swim), with each preset's motion classes and a single
// finite play, like PennyAnimation. The old animated WebPs were 144 px, so
// every slot here (60 to 190 px, 2x to 3x screens) stretched them into a blur.
// Each slot gets the smallest rig that stays sharp at 3x: layers of 256 px up
// to 128 px, 512 px up to 256 px, the full 1024 px above. A still from the
// same rig replaces the motion when the visitor prefers reduced motion.
export function mascotRigPath(pose: MascotPose, size: number): string {
  const tier = size <= 128 ? "sm/" : size <= 256 ? "md/" : "";
  return `/mascot/astro-pig/rigs-mascot/${tier}${pose}.svg`;
}

export function Mascot({ pose, size, className, priority = false }: MascotProps) {
  return (
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcSet={`/mascot/astro-pig/${pose}-still.png`} />
      <img
        src={mascotRigPath(pose, size)}
        alt=""
        width={size}
        height={size}
        className={className}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
      />
    </picture>
  );
}

// Reading screens use a still frame so the mascot adds personality without
// animating beside the page's main content. The stills are 512 px frames
// rendered from the same rigs, so next/image can serve a sharp size up to
// 256 px at 2x.
export function MascotStill({
  pose,
  size,
  className,
  float = false,
}: Omit<MascotProps, "priority"> & { float?: boolean }) {
  return (
    <Image
      src={`/mascot/astro-pig/${pose}-still.png`}
      alt=""
      width={size}
      height={size}
      className={cn(className, float && styles.float)}
    />
  );
}
