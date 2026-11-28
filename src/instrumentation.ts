/**
 * Server observability (P01-T13). Sentry is initialised only when SENTRY_DSN is
 * set; otherwise this is a no-op. Data collection is minimised (sentry-options.ts).
 * Request correlation uses the x-request-id set by proxy.ts.
 */
import * as Sentry from "@sentry/nextjs";
import { SENTRY_DATA_COLLECTION } from "@/lib/observability/sentry-options";

export async function register() {
  if (!process.env.SENTRY_DSN) return;
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
      dataCollection: SENTRY_DATA_COLLECTION,
      tracesSampleRate: 0.1,
    });
  }
}

export const onRequestError: typeof Sentry.captureRequestError = (...args) => {
  if (!process.env.SENTRY_DSN) return;
  return Sentry.captureRequestError(...args);
};
