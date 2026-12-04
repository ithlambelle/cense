// Artist: culuoart. Source: the supplied astro-pigs animation exports.
// Small exports are downsampled from the original 512px art; welcome also
// offers that original resolution. All motions play a single finite cycle.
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

// SVG rig variants in /mascot/astro-pig/rigs are the default active renderer.
// Raster exports remain available through format="webp" for comparison/rollback.
