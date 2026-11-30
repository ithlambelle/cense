# More Penny animations

Artist: culuoart. Imported from the user-supplied `astro-pigs` exports. The README and example in that asset pack were reference material; no bundled HTML, scripts or inline SVG were executed or embedded in the app.

Seven motions: hello (floating/hi), proud (thumbs-up/proud), thinking (star-chaser-front/reach), sparkle (star-chaser-front/sparkle), wiggle (top-down/wiggle), sleepy (floating/sleepy), zoomies (standing-front/zoomies).

The original 128px transparent animated WebP frames are preserved. Only the WebP ANIM loop-count field changes from infinite to one cycle. Each animation is 36 frames / 2,376 milliseconds, under 300 KB. Each still PNG is the matching first frame extracted with Sharp. No GIF/video, unsafe SVG markup, new dependencies, animation framework or script-driven rendering is used.

## Preview and integration

`/dev/penny` is a visual-only gallery following the existing dev-page gate: available locally and on Vercel Preview, 404 in production. No sign-in required, no student data, no writes or tracking. Tiles start as stills; only a selected animation loads. Play once replays that motion, and Keep all still replaces it with a PNG. OS reduced-motion settings select a PNG even when Play once is pressed.

`CENSE_PENNY_ANIMATIONS=true` opts Welcome and Learn into new motions. Unset/false preserves their existing art. Welcome uses a wave and proud thumbs-up; Learn uses a brief wave. Existing layout dimensions, 1.5-second welcome advance, focus behavior, copy, save request and navigation remain unchanged. New art is decorative (`alt=""`). No financial outcomes are inferred or celebrated. Other five poses are available in the gallery and reusable component without inserting them into unrelated flows.

## Undo

No database migrations, API changes, user-data writes or production configuration changes. Leave the flag unset to keep current app behavior. If enabled on a preview, unset it and redeploy to restore prior Welcome/Learn art. To remove everything, revert this isolated commit through a PR. Existing mascot assets and component remain untouched.

## Validation

24 single-worker focused tests passed: finite animation metadata and matching still dimensions, reduced-motion source selection, explicit gallery replay/stopping, default welcome art and existing save/navigation behavior. Targeted ESLint and TypeScript checks passed after Next route type generation. No local full build, Docker or database was started. Hosted CI and visual preview review are tracked on the PR.
