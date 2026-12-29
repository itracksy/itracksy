import { format } from "date-fns";
import { Notification, app } from "electron";
import { getCurrentUserIdLocalStorage, getUserPreferences } from "./userSettings";
import { getFocusPerformanceByPeriod } from "./focusPerformance";
import { getValue, setValue } from "./localStorage";
import { sendNotificationToWindow } from "../../helpers/notification/notification-window-utils";
import { sendAnalyticsEvent } from "../../helpers/ipc/analytics/analytics-sender";
import { logger } from "../../helpers/logger";

const LAST_SHOWN_KEY = "weeklySummary.lastShownWeekKey";

function startOfWeekMonday(d: Date): Date {
  const date = new Date(d);
  const day = date.getDay(); // 0 Sun … 6 Sat
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  date.setHours(0, 0, 0, 0);
  return date;
}

function weekKey(d: Date): string {
  return format(startOfWeekMonday(d), "yyyy-MM-dd");
}

function formatFocusHours(totalSeconds: number): string {
  const hours = totalSeconds / 3600;
  if (hours < 0.1) {
    const minutes = Math.round(totalSeconds / 60);
    return `${minutes}m`;
  }
  const rounded = Math.round(hours * 10) / 10;
  return `${rounded}h`;
}

/**
 * Show a once-per-week focus summary if enabled and not yet shown for this week.
 * Message contains duration only — never titles or URLs.
 */
export async function maybeShowWeeklySummary(): Promise<void> {
  try {
    const preferences = await getUserPreferences();
    if (preferences.notifications.weeklySummaryEnabled === false) {
      logger.info("[WeeklySummary] Disabled in preferences — skipping");
      return;
    }

    const now = new Date();
    // Show from Monday onward once the user opens the app that week
    const thisWeek = weekKey(now);
    const lastShown = await getValue(LAST_SHOWN_KEY);
    if (lastShown === thisWeek) {
      logger.info("[WeeklySummary] Already shown this week", { thisWeek });
      return;
    }

    const userId = await getCurrentUserIdLocalStorage();
    if (!userId) {
      return;
    }

    // Previous calendar week (Mon–Sun before this Monday)
    const thisMonday = startOfWeekMonday(now);
    const prevMonday = new Date(thisMonday);
    prevMonday.setDate(prevMonday.getDate() - 7);
    const prevSunday = new Date(thisMonday);
    prevSunday.setMilliseconds(-1);

    const points = await getFocusPerformanceByPeriod(
      prevMonday.getTime(),
      prevSunday.getTime(),
      userId,
      "weekly"
    );

    const totalFocusSeconds = points.reduce((sum, p) => sum + (p.totalFocusTime || 0), 0);
    const focusLabel = formatFocusHours(totalFocusSeconds);
    const title = "Your week on iTracksy";
    const body =
      totalFocusSeconds > 0
        ? `You focused ${focusLabel} last week. Keep the streak going!`
        : "No focus sessions last week. Start one today to build the habit.";

    let shown = false;
    if (preferences.notifications.showDesktopNotifications && Notification.isSupported()) {
      const notification = new Notification({
        title,
        body,
        silent: !preferences.notifications.soundEnabled,
      });
      notification.show();
      shown = true;
    }

    if (preferences.notifications.showInAppNotifications) {
      await sendNotificationToWindow({
        title,
        body,
        autoDismiss: true,
      });
      shown = true;
    }

    if (!shown) {
      logger.info("[WeeklySummary] No notification channel enabled — skipping mark");
      return;
    }

    await setValue(LAST_SHOWN_KEY, thisWeek);
    sendAnalyticsEvent("weekly_summary_shown", {
      focus_seconds: totalFocusSeconds,
      week_key: thisWeek,
      app_version: app.getVersion(),
    });
    logger.info("[WeeklySummary] Shown", { thisWeek, totalFocusSeconds });
  } catch (error) {
    logger.error("[WeeklySummary] Failed", { error });
  }
}
