/** Browser observability: active only when NEXT_PUBLIC_SENTRY_DSN is set. */
import * as Sentry from "@sentry/nextjs";
import { SENTRY_DATA_COLLECTION } from "@/lib/observability/sentry-options";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    dataCollection: SENTRY_DATA_COLLECTION,
    tracesSampleRate: 0.1,
    // No session replay: staff screens contain customer personal data.
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
  });
}

export const onRouterTransitionStart = dsn ? Sentry.captureRouterTransitionStart : undefined;
