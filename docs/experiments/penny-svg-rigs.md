# Penny SVG rigs

Stacked on #160. Source: user-supplied astro-pigs 3/svg; artwork by culuoart.

PennyAnimation now serves seven self-contained SVG rig variants for active animations. They retain the supplied high-resolution, lossless image layers and CSS transforms instead of sampling a low-resolution animated export. These are layered raster artwork in SVG rigs, not all-vector paths: the crayon texture stays soft and scaling remains limited by the original image layers.

The reviewed build-time importer accepts only svg/g/image/style elements and embedded PNG/WebP data. It rejects scripts, foreignObject, event handlers, external images/CSS imports/URLs and XML entities. The pack's example/README/scripts are not executed. Assets load with img, never object, iframe or dangerouslySetInnerHTML.

Artist-authored timing/pivots remain; infinite counts become finite cycles (about 2.4 seconds, the wave's authored delay finishes about 2.8 seconds). Reduced motion and inactive gallery tiles retain existing PNG stills. Only the selected gallery animation loads. Old WebPs remain explicitly selectable with format="webp"; the gallery's Animation format selector compares both renderers.

Small rigs (Dec 2, after Ben's size note). Each full rig holds about 21 layers at 1024 x 1024, so a 48 or 60 px Penny loaded 600 to 950 KB. `rigs/sm/` holds the same seven rigs with every layer resampled to 256 x 256 WebP (quality 85), 38 to 73 KB each, with identical markup, pivots and motion. PennyAnimation uses them for slots up to 128 CSS px (Learn's avatar, the thinking Penny, the gallery) and keeps the full rigs above that (welcome). Side by side at 60 and 128 px on a 3x screen they look the same. Regenerate with `python3 scripts/shrink-penny-rigs.py` after any import; it runs the importer's own checks on its output (`scripts/test_shrink_penny_rigs.py`).

CENSE_PENNY_ANIMATIONS and CENSE_PENNY_LEARNING_UI remain default off. Other static Mascot/MascotStill uses are unchanged. #163 can use the updated shared renderer after integration without changing lesson content.

Validation: 35 focused component/asset/welcome/gallery tests, 3 importer tests, targeted ESLint and TypeScript checks passed. A lightweight static image page in Chrome confirmed correct SVG rendering beside the old WebP at 230px. Temporary static server/tab stopped and closed. No Next server, full local build, Docker or database started. Full hosted app CI, mobile/reduced-motion browser checks and performance profiling remain pending.

Undo: revert this PR's isolated commits to restore the previous default, or use format="webp" at a chosen call site. No old assets are deleted. No migration, API, auth, recommendation, quiz or bank-flow change. No merge or production promotion authorized.
