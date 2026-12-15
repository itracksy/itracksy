import * as Sentry from "@sentry/electron/main";
import { app } from "electron";
import { SENTRY_DSN, buildSentryRelease, isSentryDevForceEnabled } from "../../config/sentry";
import { getDistributionChannel } from "../../config/distribution";
import { scrubBreadcrumb, scrubEvent } from "./privacy";

let initialized = false;

export function initSentryMain(): void {
  if (initialized) {
    return;
  }

  const forceDev = isSentryDevForceEnabled();
  const isPackaged = app.isPackaged;
  if (!isPackaged && !forceDev) {
    return;
  }

  const appVersion = app.getVersion();
  const distribution = getDistributionChannel();
  const environment = isPackaged ? "production" : "development";

  Sentry.init({
    dsn: SENTRY_DSN,
    release: buildSentryRelease(appVersion),
    environment,
    dist: `${process.platform}-${process.arch}-${distribution}`,
    tracesSampleRate: 0.1,
    beforeSend(event) {
      return scrubEvent(event as never) as typeof event;
    },
    beforeBreadcrumb(breadcrumb) {
      const scrubbed = scrubBreadcrumb(breadcrumb as never);
      return scrubbed as typeof breadcrumb;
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
}
