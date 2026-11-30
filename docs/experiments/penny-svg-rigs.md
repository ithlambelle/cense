# Penny SVG rigs

Stacked on #160. Source: user-supplied astro-pigs 3/svg; artwork by culuoart.

PennyAnimation now serves seven self-contained SVG rig variants for active animations. They retain the supplied high-resolution, lossless image layers and CSS transforms instead of sampling a low-resolution animated export. These are layered raster artwork in SVG rigs, not all-vector paths: the crayon texture stays soft and scaling remains limited by the original image layers.

The reviewed build-time importer accepts only svg/g/image/style elements and embedded PNG/WebP data. It rejects scripts, foreignObject, event handlers, external images/CSS imports/URLs and XML entities. The pack's example/README/scripts are not executed. Assets load with img, never object, iframe or dangerouslySetInnerHTML.

Artist-authored timing/pivots remain; infinite counts become finite cycles (about 2.4 seconds, the wave's authored delay finishes about 2.8 seconds). Reduced motion and inactive gallery tiles retain existing PNG stills. Only the selected gallery animation loads. Old WebPs remain explicitly selectable with format="webp"; the gallery's Animation format selector compares both renderers.

CENSE_PENNY_ANIMATIONS and CENSE_PENNY_LEARNING_UI remain default off. Other static Mascot/MascotStill uses are unchanged. #163 can use the updated shared renderer after integration without changing lesson content.

Validation: 35 focused component/asset/welcome/gallery tests, 3 importer tests, targeted ESLint and TypeScript checks passed. A lightweight static image page in Chrome confirmed correct SVG rendering beside the old WebP at 230px. Temporary static server/tab stopped and closed. No Next server, full local build, Docker or database started. Full hosted app CI, mobile/reduced-motion browser checks and performance profiling remain pending.

Undo: revert this PR's isolated commits to restore the previous default, or use format="webp" at a chosen call site. No old assets are deleted. No migration, API, auth, recommendation, quiz or bank-flow change. No merge or production promotion authorized.
