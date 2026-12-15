import posthog from "posthog-js";
import { getDistributionChannel } from "../config/distribution";

/** Product analytics event names (PostHog). */
export const AnalyticsEvents = {
  APP_OPENED: "app_opened",
  TRACKING_STARTED: "tracking_started",
  TRACKING_STOPPED: "tracking_stopped",
  TRACKING_PAUSED: "tracking_paused",
  SESSION_COMPLETED: "session_completed",
  REPORT_VIEWED: "report_viewed",
  FOCUS_SESSION_STARTED: "focus_session_started",
  FOCUS_SESSION_COMPLETED: "focus_session_completed",
  SETTINGS_CHANGED: "settings_changed",
  ONBOARDING_STARTED: "onboarding_started",
  ONBOARDING_COMPLETED: "onboarding_completed",
  FIRST_TRACKING_SESSION: "first_tracking_session",
  WEEKLY_SUMMARY_SHOWN: "weekly_summary_shown",
  UPDATE_AVAILABLE: "update_available",
  UPDATE_INSTALLED: "update_installed",
} as const;

export type AnalyticsEventName = (typeof AnalyticsEvents)[keyof typeof AnalyticsEvents];

function hasOptedOut(): boolean {
  try {
    return typeof posthog.has_opted_out_capturing === "function"
      ? posthog.has_opted_out_capturing()
      : false;
  } catch {
    return false;
  }
}

/**
 * Safe analytics interface that gracefully handles any PostHog errors
 * and respects PostHog opt-out.
 */
export const analytics = {
  identify: (userId: string, properties?: Record<string, unknown>): void => {
    if (hasOptedOut()) {
      return;
    }
    try {
      posthog.identify(userId, properties);
    } catch (error) {
      console.error("Analytics identify error:", error);
    }
  },

  track: (eventName: string, properties?: Record<string, unknown>): void => {
    if (hasOptedOut()) {
      return;
    }
    try {
      posthog.capture(eventName, properties);
    } catch (error) {
      console.error(`Analytics track error for event "${eventName}":`, error);
    }
  },

  pageView: (path: string, properties?: Record<string, unknown>): void => {
    if (hasOptedOut()) {
      return;
    }
    try {
      posthog.capture("$pageview", {
        $current_url: path,
        view_name: path.split("/").pop() || "home",
        ...properties,
      });
    } catch (error) {
      console.error(`Analytics pageView error for path "${path}":`, error);
    }
  },

  updateUserProperties: (properties: Record<string, unknown>): void => {
    if (hasOptedOut()) {
      return;
    }
    try {
      posthog.people.set(properties);
    } catch (error) {
      console.error("Analytics updateUserProperties error:", error);
    }
  },

  registerGlobalProperties: (properties: Record<string, unknown>): void => {
    try {
      posthog.register(properties);
    } catch (error) {
      console.error("Analytics registerGlobalProperties error:", error);
    }
  },
};

/**
 * Register super properties that must ride on every event
 * (app_version, os/platform, distribution).
 */
export function registerAnalyticsSuperProperties(appVersion: string): void {
  const platform =
    typeof navigator !== "undefined" && /Mac/i.test(navigator.platform)
      ? "darwin"
      : typeof navigator !== "undefined" && /Win/i.test(navigator.platform)
        ? "win32"
        : typeof navigator !== "undefined" && /Linux/i.test(navigator.platform)
          ? "linux"
          : process.platform || "unknown";

  analytics.registerGlobalProperties({
    app_platform: "electron",
    app_version: appVersion,
    os: platform,
    platform,
    distribution: getDistributionChannel(),
    environment: process.env.NODE_ENV || "production",
  });
}
