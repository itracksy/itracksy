import { Activity } from "@/types/activity";
import { upsertActivity } from "./activities";
import { TRACKING_INTERVAL } from "../../config/tracking";
import { extractDomainWindows, urlContainsDomain } from "../../utils/url";
import { logger } from "../../helpers/logger";
import {
  checkAccessibilityPermission,
  checkScreenRecordingPermission,
  getCurrentUserIdLocalStorage,
} from "./userSettings";
import {
  createTimeEntry,
  getActiveTimeEntry,
  updateTimeEntry,
  getLastSessionByMode,
} from "./timeEntry";
import { sendNotificationService, sendNotificationWhenNoActiveEntry } from "./notification";
import { createNotification } from "./notifications";
import db from "../db";
import { timeEntries } from "../db/schema";
import { eq, sql } from "drizzle-orm";
import { formatDuration } from "../../utils/formatTime";
import { getTray } from "../../main";
import { extractUrlFromBrowserTitle } from "../../helpers/extractUrlFromBrowserTitle";
import { findMatchingRules } from "./activityRules";
import { showBlockingNotification } from "./blocking-notification-service";
import { sendClockUpdate } from "../../helpers/ipc/clock/clock-listeners";
import { onSystemStateChange, isSystemActive } from "./systemMonitor";
import {
  pauseActiveSession,
  resumeActiveSession,
  clearPausedSession,
  getPausedSession,
} from "./sessionPause";
import { PERMISSION_ERROR_CHANNEL } from "../../helpers/ipc/permission/permission-channels";

// Export debug utilities for development
let trackingIntervalId: NodeJS.Timeout | null = null;
let lastNotificationTime: number = 0;
let isTrackingPaused: boolean = false;
let systemMonitorUnsubscribe: (() => void) | null = null;

let isAccessibilityError: boolean = false;
let lastPermissionRetryTime: number = 0;
const NOTIFICATION_COOLDOWN = 10 * 1000; // 10 seconds in milliseconds
const PERMISSION_RETRY_INTERVAL = 60 * 1000; // Retry permission check every 60 seconds

/**
 * Force resume tracking - used when user explicitly clicks Resume in the dialog
 * This is a safety net in case the system state listener didn't fire correctly
 */
export const forceResumeTracking = (): void => {
  const wasTrackingPaused = isTrackingPaused;
  isTrackingPaused = false;
  logger.info("[Tracking] forceResumeTracking called", {
    wasTrackingPaused,
    isTrackingPausedNow: isTrackingPaused,
    isSystemActive: isSystemActive(),
  });
};

/**
 * Get current tracking state for debugging
 */
export const getTrackingState = (): {
  isTrackingPaused: boolean;
  isSystemActive: boolean;
  hasTrackingInterval: boolean;
} => {
  return {
    isTrackingPaused,
    isSystemActive: isSystemActive(),
    hasTrackingInterval: trackingIntervalId !== null,
  };
};

/**
 * Update tray status when system becomes active
 */
const updateTrayForActiveSystem = async (): Promise<void> => {
  try {
    const userId = await getCurrentUserIdLocalStorage();
    if (!userId) {
      return;
    }

    const activeEntry = await getActiveTimeEntry(userId);
    if (!activeEntry || activeEntry.endTime) {
      const tray = getTray();
      if (tray) {
        tray.setTitle("");
      }
      return;
    }

    const pausedSession = getPausedSession();
    if (pausedSession?.timeEntryId === activeEntry.id) {
      const tray = getTray();
      if (tray) {
        tray.setTitle("⏸");
      }
      return;
    }

    // Update tray with current session info
    const durationInSeconds = Math.floor((Date.now() - activeEntry.startTime) / 1000);
    const formattedDuration = formatDuration(durationInSeconds);
    const modePrefix = activeEntry.isFocusMode ? "🎯" : "🚀";

    const tray = getTray();
    if (tray) {
      tray.setTitle(`${modePrefix} ${formattedDuration}`);
    }
  } catch (error) {
    logger.error("[updateTrayForActiveSystem] Error updating tray", { error });
  }
};

export const startTracking = async (): Promise<void> => {
  // Clear any existing interval
  stopTracking({ emitStopped: false });

  try {
    const { sendAnalyticsEvent } = await import("../../helpers/ipc/analytics/analytics-sender");
    sendAnalyticsEvent("tracking_started");

    const { hasSentFirstTrackingSession, markFirstTrackingSessionSent } = await import(
      "./onboarding"
    );
    if (!(await hasSentFirstTrackingSession())) {
      sendAnalyticsEvent("first_tracking_session", {
        platform: process.platform,
      });
      await markFirstTrackingSessionSent();
    }
  } catch {
    // Analytics must never break tracking
  }

  // Set up system state monitoring
  systemMonitorUnsubscribe = onSystemStateChange(async (isActive: boolean) => {
    logger.info("[Tracking] System state change received", {
      isActive,
      wasTrackingPaused: isTrackingPaused,
    });

    if (isActive) {
      logger.info("[Tracking] System became active - checking for paused session");
      const wasTrackingPaused = isTrackingPaused;
      isTrackingPaused = false;
      logger.info("[Tracking] isTrackingPaused set to false", { wasTrackingPaused });

      // Check if there's a paused session that needs resume confirmation
      const pausedSession = getPausedSession();
      logger.info("[Tracking] Paused session check", {
        hasPausedSession: !!pausedSession,
        isManualPause: pausedSession?.isManualPause,
        timeEntryId: pausedSession?.timeEntryId,
      });
      if (pausedSession && !pausedSession.isManualPause) {
        // Get the active entry to include in the resume notification
        const userId = await getCurrentUserIdLocalStorage();
        if (userId) {
          const activeEntry = await getActiveTimeEntry(userId);
          if (activeEntry && activeEntry.id === pausedSession.timeEntryId && !activeEntry.endTime) {
            // Send IPC to show resume dialog
            const { sendPauseStateUpdate } = await import(
              "../../helpers/ipc/session-pause/session-pause-sender"
            );
            sendPauseStateUpdate({
              isPaused: true,
              pausedAt: pausedSession.pausedAt,
              timeEntryId: pausedSession.timeEntryId,
              requiresResume: true,
              activeEntry,
            });
          }
        }
      }

      await updateTrayForActiveSystem();
    } else {
      logger.info("[Tracking] System became inactive - pausing tracking");
      isTrackingPaused = true;
      try {
        const { sendAnalyticsEvent } = await import("../../helpers/ipc/analytics/analytics-sender");
        sendAnalyticsEvent("tracking_paused");
      } catch {
        // ignore
      }
      // Pause the current session
      await pauseActiveSession();
      // Update tray to show paused status
      const tray = getTray();
      if (tray) {
        tray.setTitle("💤"); // Sleep emoji to indicate paused state
      }
    }
  });

  // Start the interval
  trackingIntervalId = setInterval(async () => {
    try {
      // Skip tracking if system is inactive (sleeping or locked)
      const systemActive = isSystemActive();
      if (isTrackingPaused || !systemActive) {
        // Log occasionally to avoid spam (roughly every 30 seconds)
        if (Math.random() < 0.1) {
          logger.debug("[Tracking] Skipping tracking interval", {
            isTrackingPaused,
            isSystemActive: systemActive,
          });
        }
        return;
      }

      const userId = await getCurrentUserIdLocalStorage();
      if (!userId) {
        return;
      }

      const activeEntry = await getActiveTimeEntry(userId);

      if (!activeEntry || activeEntry.endTime) {
        // No active entry, or entry has ended
        sendNotificationWhenNoActiveEntry(userId);
        // Update tray title to default
        const tray = getTray();
        if (tray) {
          tray.setTitle("");
        }
        return;
      }

      const pausedSession = getPausedSession();
      const isActiveEntryPaused = pausedSession?.timeEntryId === activeEntry.id;
      if (isActiveEntryPaused) {
        const tray = getTray();
        if (tray) {
          tray.setTitle("⏸");
        }

        const elapsedSeconds = Math.max(
          0,
          Math.floor(((pausedSession?.pausedAt ?? Date.now()) - activeEntry.startTime) / 1000)
        );

        await sendClockUpdate({
          activeEntry,
          currentTime: Date.now(),
          elapsedSeconds,
        });
        return;
      }

      // Update tray title with duration and mode
      const elapsedSeconds = Math.floor((Date.now() - activeEntry.startTime) / 1000);
      const formattedDuration = formatDuration(elapsedSeconds);
      // Use emoji for mode (🎯=Focus, 🚀=Break)
      const modePrefix = activeEntry.isFocusMode ? "🎯" : "🚀";

      const tray = getTray();
      if (tray) {
        // Keep the title short to fit within macOS tray title character limit
        // Format: F 12:34 or B 12:34
        tray.setTitle(`${modePrefix} ${formattedDuration}`);
      }

      // Send update to clock window
      await sendClockUpdate({
        activeEntry,
        currentTime: Date.now(),
        elapsedSeconds: elapsedSeconds,
      });

      const targetSeconds = (activeEntry.targetDuration ?? 0) * 60;
      const timeRemaining = targetSeconds - elapsedSeconds;

      // Send 1-minute warning notification (sendNotificationService checks user preferences internally)
      if (timeRemaining > 0) {
        await sendNotificationService(activeEntry, timeRemaining);
      }

      const timeExceeded = elapsedSeconds - targetSeconds;
      if (timeExceeded > 0) {
        if (activeEntry.autoStopEnabled) {
          //stop the session when time is exceeded
          await updateTimeEntry(activeEntry.id, { endTime: Date.now() });

          // Auto-start new session with opposite mode
          const newMode = !activeEntry.isFocusMode; // Switch mode

          // Get duration from last session of the new mode
          const lastSessionOfNewMode = await getLastSessionByMode(userId, newMode);
          const defaultDuration = newMode ? 25 : 15; // Fallback defaults
          const targetDuration = lastSessionOfNewMode?.targetDuration ?? defaultDuration;
          const description = newMode ? "Focus Time" : "Break Time";

          await createTimeEntry(
            {
              isFocusMode: newMode,
              startTime: Date.now(),
              targetDuration: targetDuration,
              description: description,
              autoStopEnabled: activeEntry.autoStopEnabled, // Preserve auto-stop setting
            },
            userId
          );

          return;
        }
      }

      // Reset permission error flag periodically to retry
      if (isAccessibilityError) {
        const now = Date.now();
        if (now - lastPermissionRetryTime >= PERMISSION_RETRY_INTERVAL) {
          logger.info("[Tracking] Resetting permission error flag to retry", {
            lastRetryTime: new Date(lastPermissionRetryTime).toISOString(),
            timeSinceLastRetry: now - lastPermissionRetryTime,
          });
          isAccessibilityError = false;
          lastPermissionRetryTime = now;
        } else {
          return;
        }
      }

      const getWindows = await import("get-windows");

      const result = await getWindows.activeWindow({
        // Without a permission, still record the app and the time: only its title or
        // website is missing. Asking for one that was not granted records nothing at all.
        accessibilityPermission: checkAccessibilityPermission(),
        screenRecordingPermission: checkScreenRecordingPermission(),
      });

      if (!result) {
        // No active window - this is normal when no window is focused
        return;
      }

      const transformedActivities: Activity = {
        platform: result.platform,
        isFocusMode: activeEntry.isFocusMode,
        activityId: result.id,
        timeEntryId: activeEntry.id,
        title: result.title,
        ownerPath: result.owner.path,
        ownerProcessId: result.owner.processId,
        ownerName: result.owner.name,
        timestamp: Date.now(),
        duration: TRACKING_INTERVAL / 1000, // seconds
        url:
          result.platform === "windows" &&
          (result.owner.name === "Google Chrome" ||
            result.owner.name === "Mozilla Firefox" ||
            result.owner.name === "Microsoft Edge")
            ? extractUrlFromBrowserTitle(result.title, result.owner.name)
            : //@ts-ignore
              result.url,
        userId,
      };

      const url = transformedActivities.url?.toLowerCase();
      const extractedDomain = url ? extractDomainWindows(url) : null;

      // Keep original case for appName to match rules correctly
      const appName = transformedActivities.ownerName;

      // Define rule with a default value to avoid reference errors

      const rule = await findMatchingRules(transformedActivities);

      const isBlocked = rule && rule.rating === 0;
      await upsertActivity({ ...transformedActivities, rating: rule ? rule.rating : null });

      // Check if this is a domain-based rule (rule has a non-empty domain property)
      const isBlockedDomain = rule?.domain && rule.domain.trim() !== "";

      // Show notification in full-screen window
      if (
        activeEntry.isFocusMode &&
        isBlocked &&
        (!activeEntry.whiteListedActivities ||
          !activeEntry.whiteListedActivities
            .split(",")
            .includes(isBlockedDomain ? (extractedDomain ?? "unknown") : appName)) &&
        Date.now() - lastNotificationTime >= NOTIFICATION_COOLDOWN
      ) {
        showNotificationWarningBlock({
          title: transformedActivities.title,
          detail: `Blocked by rule: ${rule?.name || "Unknown"}`,
          userId,
          timeEntryId: activeEntry.id,
          appOrDomain: isBlockedDomain ? (extractedDomain ?? "unknown") : appName,
          appName: appName,
          domain: extractedDomain ?? undefined,
          ruleId: rule?.id,
          ruleName: rule?.name,
        });
      }
    } catch (error) {
      // Check if the error is related to accessibility/screen recording permissions
      const errorStdout =
        error && typeof error === "object" && "stdout" in error
          ? (error as { stdout: unknown }).stdout
          : null;
      const isPermissionError = Boolean(
        typeof errorStdout === "string" && errorStdout.includes("permission")
      );

      if (isPermissionError) {
        // Only log and notify on first occurrence to avoid spam
        if (!isAccessibilityError) {
          logger.warn(
            "[startTracking] Screen recording permission required - tracking paused until granted",
            {
              errorStdout,
              willRetryIn: `${PERMISSION_RETRY_INTERVAL / 1000} seconds`,
            }
          );
          isAccessibilityError = true;
          lastPermissionRetryTime = Date.now();

          // Notify renderer about permission issue
          try {
            const { BrowserWindow } = await import("electron");
            const windows = BrowserWindow.getAllWindows();
            windows.forEach((win) => {
              if (!win.isDestroyed()) {
                win.webContents.send(PERMISSION_ERROR_CHANNEL, {
                  type: "screen-recording",
                  message:
                    "Screen recording permission is not working. Please re-grant permission.",
                  timestamp: Date.now(),
                });
              }
            });
            logger.info("[startTracking] Sent permission-error notification to renderer", {
              windowCount: windows.length,
              channel: PERMISSION_ERROR_CHANNEL,
            });
          } catch (ipcError) {
            logger.error("[startTracking] Failed to send permission-error to renderer", {
              ipcError,
            });
          }
        }
        // Don't throw - just skip tracking until permission is granted
        return;
      }

      // Log other errors normally
      logger.error("[startTracking] Error occurred while tracking", { error });
    }
  }, TRACKING_INTERVAL);
};

const stopTracking = (options?: { emitStopped?: boolean }): void => {
  const wasRunning = trackingIntervalId !== null || systemMonitorUnsubscribe !== null;

  if (trackingIntervalId) {
    clearInterval(trackingIntervalId);
    trackingIntervalId = null;
  }

  // Clean up system monitor subscription
  if (systemMonitorUnsubscribe) {
    systemMonitorUnsubscribe();
    systemMonitorUnsubscribe = null;
  }

  // Clear any paused session state
  clearPausedSession();

  // Reset tracking state
  isTrackingPaused = false;

  if (options?.emitStopped !== false && wasRunning) {
    void import("../../helpers/ipc/analytics/analytics-sender")
      .then(({ sendAnalyticsEvent }) => {
        sendAnalyticsEvent("tracking_stopped");
      })
      .catch(() => {
        // ignore
      });
  }
};

// No longer needed as we're using sendBlockingNotificationToWindow
// function createNotificationWarningBlockWindow() has been removed

function showNotificationWarningBlock({
  title,
  detail,
  userId,
  timeEntryId,
  appOrDomain,
  appName,
  domain,
  ruleId,
  ruleName,
}: {
  title: string;
  detail: string;
  userId: string;
  timeEntryId: string;
  appOrDomain: string;
  appName?: string;
  domain?: string;
  ruleId?: string;
  ruleName?: string;
}) {
  createNotification({
    title,
    body: detail,
    type: "blocking_notification",
    userId,
    createdAt: Date.now(),
    timeEntryId,
  });

  // Send blocking notification to a dedicated window
  showBlockingNotification({
    title,
    detail,
    userId,
    timeEntryId,
    appOrDomain,
    appName,
    domain,
    ruleId,
    ruleName,
  })
    .then(async (response: number) => {
      lastNotificationTime = Date.now();

      // Handle response based on button clicked
      if (response === 0) {
        // User chose "Continue Working"
        await db
          .update(timeEntries)
          .set({
            whiteListedActivities: sql`CASE
              WHEN white_listed_activities IS NULL OR white_listed_activities = '' THEN ${appOrDomain}
              ELSE white_listed_activities || ',' || ${appOrDomain}
            END`,
          })
          .where(eq(timeEntries.id, timeEntryId));
      } else if (response === 1) {
        // User chose "Return to Focus"
        // Continue showing notifications after cooldown
      } else if (response === 2) {
        // User chose "Take a Break"
        const userId = await getCurrentUserIdLocalStorage();
        if (!userId) {
          return;
        }
        // get the current time entry and stop it
        const timeEntry = await getActiveTimeEntry(userId);
        if (!timeEntry) {
          return;
        }
        await updateTimeEntry(timeEntry.id, { endTime: Date.now() });
        // start a new time entry in break mode
        await createTimeEntry(
          {
            isFocusMode: false,
            startTime: Date.now(),
            targetDuration: 15,
            description: "Break Time",
          },
          userId
        );
      } else if (response === -1) {
        // User dismissed the notification without making a choice
        logger.info("[showNotificationWarningBlock] Notification dismissed without action");
        // Similar to "Return to Focus" - continue showing notifications after cooldown
      }
    })
    .catch((error: Error) => {
      logger.error("[showNotificationWarningBlock] Error showing blocking notification", { error });
    });
}
