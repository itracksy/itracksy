import * as Sentry from "@sentry/electron/main";
import { app } from "electron";
import { SENTRY_DSN, buildSentryRelease, isSentryDevForceEnabled } from "../../config/sentry";
import { getDistributionChannel } from "../../config/distribution";
import { readPrivacySettings } from "../../main/privacy-settings";
import { scrubBreadcrumb, scrubEvent } from "./privacy";

let initialized = false;

export function initSentryMain(): void {
  if (initialized) {
    return;
  }

  // Crash reporting must never be the reason the app does not open. In 1.0.294 it was:
  // the SDK threw because it needed a newer Electron, and no window ever appeared.
  try {
    const isPackaged = app.isPackaged;
    if (!isPackaged && !isSentryDevForceEnabled()) {
      return;
    }
    if (!readPrivacySettings().crashReports) {
      return;
    }

    const appVersion = app.getVersion();
    const distribution = getDistributionChannel();

    Sentry.init({
      dsn: SENTRY_DSN,
      release: buildSentryRelease(appVersion),
      environment: isPackaged ? "production" : "development",
      dist: `${process.platform}-${process.arch}-${distribution}`,
      sendDefaultPii: false,
      // Crashes and errors only: no performance traces and no session counts.
      integrations: (defaults) =>
        defaults.filter((integration) => integration.name !== "MainProcessSession"),
      beforeSend(event) {
        return scrubEvent(event as never) as typeof event;
      },
      beforeBreadcrumb(breadcrumb) {
        return scrubBreadcrumb(breadcrumb as never) as typeof breadcrumb;
      },
      initialScope: {
        tags: {
          os: process.platform,
          arch: process.arch,
          distribution,
          app_version: appVersion,
        },
      },
    });

    initialized = true;
  } catch (error) {
    console.error("[Sentry] Crash reporting is off: it failed to start", error);
  }
}

/** Off takes effect at once. On takes effect at once too, unless the app started with it off. */
export function setCrashReportsEnabled(enabled: boolean): void {
  const options = Sentry.getClient()?.getOptions();
  if (options) {
    options.enabled = enabled;
  }
}
