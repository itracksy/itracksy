import { app } from "electron";
import {
  makeUserNotifier,
  updateElectronApp,
  UpdateSourceType,
  type IUpdateInfo,
} from "update-electron-app";
import { shouldUseSelfUpdate } from "../config/distribution";
import { logger } from "../helpers/logger";
import { sendAnalyticsEvent } from "../helpers/ipc/analytics/analytics-sender";

let initialized = false;

/**
 * Wire Squirrel (Windows) / ZIP (macOS) auto-updates via update.electronjs.org.
 * Store/MSIX builds skip this. Linux is not supported by the public update service;
 * those builds rely on VersionChecker + GitHub Releases download.
 *
 * Old installs still get prompted because update.electronjs.org compares against
 * the GitHub Releases feed independently of PostHog app_version.
 */
export function initializeAutoUpdate(): void {
  if (initialized) {
    return;
  }
  initialized = true;

  if (!app.isPackaged) {
    logger.info("[AutoUpdate] Skipping — unpackaged / development build");
    return;
  }

  if (!shouldUseSelfUpdate()) {
    logger.info("[AutoUpdate] Skipping — store distribution manages updates");
    return;
  }

  if (process.platform !== "darwin" && process.platform !== "win32") {
    logger.info(
      "[AutoUpdate] Skipping native updater on",
      process.platform,
      "— use VersionChecker"
    );
    return;
  }

  try {
    const defaultNotify = makeUserNotifier();
    updateElectronApp({
      updateSource: {
        type: UpdateSourceType.ElectronPublicUpdateService,
        repo: "itracksy/itracksy",
      },
      updateInterval: "1 hour",
      notifyUser: true,
      logger: {
        log: (...args: unknown[]) => logger.info("[AutoUpdate]", ...args),
        info: (...args: unknown[]) => logger.info("[AutoUpdate]", ...args),
        warn: (...args: unknown[]) => logger.warn("[AutoUpdate]", ...args),
        error: (...args: unknown[]) => logger.error("[AutoUpdate]", ...args),
      },
      onNotifyUser: (info: IUpdateInfo) => {
        sendAnalyticsEvent("update_available", {
          source: "update_electron_app",
          platform: process.platform,
          release_name: info.releaseName || null,
        });
        defaultNotify(info);
      },
    });
    logger.info("[AutoUpdate] Initialized for", process.platform);
  } catch (error) {
    logger.error("[AutoUpdate] Failed to initialize", { error });
  }
}
