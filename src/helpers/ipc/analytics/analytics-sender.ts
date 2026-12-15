import { BrowserWindow } from "electron";
import { ANALYTICS_CAPTURE_CHANNEL } from "./analytics-channels";
import { logger } from "../../logger";

/**
 * Forward an analytics event from the main process to renderer windows
 * (PostHog runs in the renderer).
 */
export function sendAnalyticsEvent(eventName: string, properties?: Record<string, unknown>): void {
  try {
    const payload = { eventName, properties: properties ?? {} };
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send(ANALYTICS_CAPTURE_CHANNEL, payload);
      }
    }
  } catch (error) {
    logger.error("[Analytics] Failed to send analytics event to renderer", {
      error,
      eventName,
    });
  }
}
