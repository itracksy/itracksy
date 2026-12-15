import * as Sentry from "@sentry/electron/renderer";
import { isSentryDevForceEnabled } from "../../config/sentry";
import { scrubBreadcrumb, scrubEvent } from "./privacy";

let initialized = false;

/**
 * Renderer Sentry init. Events are forwarded through the main process;
 * DSN/release/environment are configured there.
 * Off in Vite/dev unless VITE_SENTRY_ENABLE_DEV / SENTRY_ENABLE_DEV is set.
 */
export function initSentryRenderer(): void {
  if (initialized) {
    return;
  }

  const isDev = process.env.NODE_ENV === "development";

  if (isDev && !isSentryDevForceEnabled()) {
    return;
  }

  Sentry.init({
    // Keep tracing light; no session replay (privacy + cost).
    tracesSampleRate: 0.1,
    beforeSend(event) {
      return scrubEvent(event as never) as typeof event;
    },
    beforeBreadcrumb(breadcrumb) {
      const scrubbed = scrubBreadcrumb(breadcrumb as never);
      return scrubbed as typeof breadcrumb;
    },
  });

  initialized = true;
}
