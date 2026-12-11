// First, before any module that builds a Zod schema (lib/zod-jitless.ts).
import "@/lib/zod-jitless";

import { startAnalytics } from "@/lib/analytics";

// Product analytics (PostHog). Loaded once the page has loaded and the browser
// is idle (lib/analytics.ts, startAnalytics), so its library never competes
// with the app's own code on a phone. Off unless the project token is set, so
// local runs, tests and CI send nothing. Which deployments send is decided by
// where the token is set in Vercel; every event carries `environment` so
// previews can be filtered out.
const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

if (token) startAnalytics(token);
