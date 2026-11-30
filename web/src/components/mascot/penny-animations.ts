// Artist: culuoart. Source: the supplied astro-pigs animation exports.
// Files preserve the original frames; only the WebP loop count changes to 1.
export const PENNY_ANIMATIONS = {
  hello: { label: "A little wave", source: "floating/hi" },
  proud: { label: "Thumbs up", source: "thumbs-up/proud" },
  thinking: { label: "Reaching for a star", source: "star-chaser-front/reach" },
  sparkle: { label: "Star sparkle", source: "star-chaser-front/sparkle" },
  wiggle: { label: "Space wiggle", source: "top-down/wiggle" },
  sleepy: { label: "Sleepy float", source: "floating/sleepy" },
  zoomies: { label: "Space zoomies", source: "standing-front/zoomies" },
} as const;
export type PennyAnimationPose = keyof typeof PENNY_ANIMATIONS;
