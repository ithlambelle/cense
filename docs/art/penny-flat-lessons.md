# Simplified Penny lesson artwork

The user supplied three references for flat, playful app illustrations: rounded shapes, solid colors, clean silhouettes and a few props. The previous detailed storybook scenes were too elaborate for that direction.

Eight original, editable SVG drawings now live in `web/public/illustrations/penny-lessons/flat-v2/`. `web/scripts/draw-penny-lessons.py` is their deterministic source. They use only vector shapes and simple strokes: no embedded raster layers, gradients, filters, scripts, external resources or animation. The set totals25,088 bytes. Penny retains the pig's ears, snout, tail and astronaut bubble helmet, simplified into a clear flat silhouette.

Built-in image generation was used for two initial style explorations. Those drafts still contained tonal shading, so the selected final assets were drawn as native vectors to enforce the flat-color direction. The user's reference images are not bundled or copied into the app. No third-party character is reproduced.

All eight supported checked lessons use the new assets; unknown/model answers remain without inferred art. Existing answer copy, caveats, source links, optional supporting explanation and full-size links are retained. Art appears inline. SVGs are served directly with fixed480x320 geometry and accessible descriptions. Previous PNG artwork remains for rollback; no saved data is deleted.

Validation:41 focused lesson/chat/asset checks, targeted ESLint and capped TypeScript passed. Asset checks verify the viewBox and absence of scripts, image embeds, gradients, filters and external resources. A contact sheet was visually reviewed. Hosted preview/browser checks are recorded with the delivered artifact.

Preview branch culubo/penny-full-app-demo, draft PR165. No production promotion, merge, database/auth change or Slack message. Existing broader integration E2E failures and unapplied database migrations remain unresolved by this art-only revision. Revert this commit to restore the previous illustration style.
