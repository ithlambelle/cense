# Penny SVG full-app demo

Preview branch: culubo/penny-full-app-demo. Combines #164 SVG renderer with #163 checked-answer visuals. This is the real app at /, with existing account, quiz, card, Learn and bank routes. It does not replace authentication or use fake user data.

The existing Penny experiments activate automatically only when VERCEL_ENV=preview and VERCEL_GIT_COMMIT_REF=culubo/penny-full-app-demo. Production and other branches do not inherit that demo activation. Explicit original flags still work as before. The unsigned landing mascot also uses the SVG in this preview, making the actual app's change visible before Cense sign-in. Welcome, Learn greeting and pending chat art use the shared SVG component; checked lesson visuals accompany the existing answers and sources.

Existing Cense sign-in remains required for personal pages. The preview Supabase project's Google provider was previously disabled; email code/password flows remain available. Vercel Deployment Protection can require a separate Vercel sign-in. No provider or security settings are changed.

Validation: 73 focused component/asset/routing/lesson/preview-guard tests, targeted lint and TypeScript checks passed. The two upstream start-page assertions are updated to include the new optional animatedPenny=false prop, matching existing default behavior. No full local build, Docker or DB was started. Hosted preview and full CI tracked on the draft PR.

Undo: close the demo PR/stop using its branch preview. No production traffic, environment variables or aliases were changed. No merges, production promotion, new user data or Slack post.
