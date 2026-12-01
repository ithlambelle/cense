# Penny proportions and short lesson animations

Refine the approved flat style: remove the mouth, lower and widen the body into a horizontal pig belly, give Penny four short hooves and a front-facing snout. The original upright humanlike torso and hand gestures are removed. Tail, ears, spacesuit and bubble helmet preserve her identity. All eight drawings share the corrected silhouette.

Each scene has an animated SVG and an independent static SVG. Motion is native SVG/CSS: two blinks, a small head nod, a tail wag, gentle belly breathing and a short prop entrance. Budget/credit/emergency scenes give the loose coin a small nudge; savings jars have a small coin spring. The example utilization segment rises to its exact final one-fifth height. All motion stops by3.6 seconds; there are no perpetual loops.

Replay illustration changes the image URL's play value to start a fresh sequence. Keep illustration still selects the static SVG. The browser's reduced-motion preference selects a static picture source regardless of Replay, and each animated SVG also has an internal reduced-motion rule. That rule disables animations without resetting the SVG placement transforms. Explanations and source links remain unchanged.

Artwork stays under the existing preview/lesson feature activation. No banking, recommendation, auth, API or database changes. Default personal data is not touched. No production merge/promotion or Slack post.

Validation:50 single-worker lesson/chat/asset checks plus targeted ESLint and capped TypeScript passed. Tests cover four hooves, a wider-than-tall belly, removed smile path, valid SVGs, independent static files, finite motion, reduced-motion sources and still/replay controls. Contact sheet reviewed. Hosted build/browser verification recorded in the delivered artifact. Broader integration E2E/database prerequisites remain separately tracked and unresolved.

The same deterministic source, web/scripts/draw-penny-lessons.py, generates all16 files. Revert this focused commit on the preview branch to restore the previous proportions and static artwork.
