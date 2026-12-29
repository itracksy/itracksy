import * as Sentry from "@sentry/electron/renderer";
import { isSentryDevForceEnabled } from "../../config/sentry";
import { scrubBreadcrumb, scrubEvent } from "./privacy";

let initialized = false;

/**
 * Renderer Sentry init. Events go through the main process, which holds the DSN
 * and stops them when crash reports are switched off.
 * Off in Vite/dev unless VITE_SENTRY_ENABLE_DEV / SENTRY_ENABLE_DEV is set.
 */
export function initSentryRenderer(): void {
  if (initialized) {
    return;
  }

  if (process.env.NODE_ENV === "development" && !isSentryDevForceEnabled()) {
    return;
  }

  try {
    Sentry.init({
      sendDefaultPii: false,
      beforeSend(event) {
        return scrubEvent(event as never) as typeof event;
      },
      beforeBreadcrumb(breadcrumb) {
        return scrubBreadcrumb(breadcrumb as never) as typeof breadcrumb;
      },
    });
    initialized = true;
  } catch (error) {
    console.error("[Sentry] Crash reporting is off: it failed to start", error);
  }
}
