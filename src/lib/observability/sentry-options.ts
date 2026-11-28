import type { BrowserOptions } from "@sentry/nextjs";

type DataCollection = NonNullable<BrowserOptions["dataCollection"]>;

/**
 * Sentry data-collection policy. Sentry 11 defaults collect cookies, all HTTP
 * headers and request bodies — that would include session cookies and sign-in
 * form bodies (passwords). We collect the minimum (docs/SECURITY.md §1).
 */
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { allow: ["user-agent", "x-request-id"] }, response: false },
  httpBodies: [],
  urlQueryParams: false,
} satisfies DataCollection;
