# Penny illustrations matched to the selected reference

The user explicitly selected the earlier round, seated/floating, mouth-free pig illustration (the income coin with three budget containers) as the master for the remaining lessons. That latest reference supersedes the newer quadruped SVG proportions. The selected clean original is used for the budget lesson; the screenshot's stray marks are not part of the artwork.

Seven matching1536x1024 PNG illustrations were made with the built-in image-generation tool, using that exact master as identity/style reference. The same round head, snout, ears, helmet highlights, short white body, violet cuffs, seated hooves, curled tail and soft mint/blue/violet/gold treatment are retained. Each lesson has only a few large concept props on white. Assets are in web/public/illustrations/penny-lessons/matched-v3/. Exact final prompts are in penny-matched-prompts.json. The original budget master was reused unchanged rather than regenerated.

All eight supported checked answers now use this family. Existing answer text, caveats and sources remain. Full-size artwork links remain. Earlier PNG and SVG assets are preserved, allowing a focused commit revert.

Motion is intentionally applied to the displayed artwork's character region and prop region as separate CSS-clipped layers, sharing one cached responsive image URL. Penny settles gently for3.6s; props enter for600ms. These are whole-character/group motions, not the previous native SVG eye/tail rig animation. Replay remounts the layers to restart the finite motion. Keep illustration still removes the motion classes. Reduced-motion CSS disables character, prop and explanation-step animations. No perpetual loops or new animation runtime. Compositions keep a white gap between the character and props to prevent clipping objects at the layer boundary.

Validation:43 focused lesson/chat/asset checks, targeted ESLint and capped TypeScript passed. All seven generated scenes were visually inspected; utilization has one filled compartment and four empty ones. Asset tests verify full-resolution PNGs and the finite/reduced-motion CSS. Hosted build/browser checks are tracked with the delivered artifact.

This revision touches artwork, presentation/tests and documentation only. No production merge/promotion, database/auth/banking change or Slack message. The broader integration's existing end-to-end failures and migration prerequisites remain separately tracked. Undo by reverting this focused preview commit.
