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

// Self-contained SVG rigs replace the old low-resolution exports everywhere.
// Reduced motion uses the same high-resolution artwork without motion classes.
export function Mascot({ pose, size, className, priority = false }: MascotProps) {
  const asset = `/mascot/astro-pig/rigs/${pose}`;

  return (
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcSet={`${asset}-still.svg`} />
      {/* SVG animation is served directly without image optimization. */}
      <img
        src={`${asset}.svg`}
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
// playing motion beside the page's main content.
export function MascotStill({
  pose,
  size,
  className,
  float = false,
}: Omit<MascotProps, "priority"> & { float?: boolean }) {
  return (
    <Image
      src={`/mascot/astro-pig/rigs/${pose}-still.svg`}
      unoptimized
      alt=""
      width={size}
      height={size}
      className={cn(className, float && styles.float)}
    />
  );
}
