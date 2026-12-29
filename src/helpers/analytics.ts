import posthog, { type CaptureResult } from "posthog-js";
import { getDistributionChannel } from "../config/distribution";
import { config } from "../config/env";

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
  NAVIGATION_ERROR: "navigation_error",
  PAGE_VIEW: "$pageview",
} as const;

/**
 * Everything an event may carry. Anything else is dropped, including what posthog-js adds by
 * itself: its page address holds the install folder, which can hold the person's name.
 */
const ALLOWED_PROPERTIES = new Set([
  // Needed by PostHog. The ID is random.
  "token",
  "distinct_id",
  "$insert_id",
  "$time",
  "$lib",
  "$lib_version",
  "$process_person_profile",
  // About the app
  "app_platform",
  "app_version",
  "os",
  "platform",
  "distribution",
  "environment",
  // About the feature used
  "activity_count",
  "category_counts",
  "current_version",
  "duration_seconds",
  "focus_seconds",
  "is_focus_mode",
  "latest_version",
  "rating_counts",
  "report_type",
  "setting_keys",
  "source",
  "target_duration_seconds",
  "time_range",
  "view_name",
  "week_key",
]);

const ALLOWED_EVENTS = new Set<string>(Object.values(AnalyticsEvents));

let enabled = false;
let started = false;

/** Last step before an event leaves the app. */
export function sanitizeEvent(event: CaptureResult | null): CaptureResult | null {
  if (!enabled || !event || !ALLOWED_EVENTS.has(event.event)) {
    return null;
  }
  const properties: CaptureResult["properties"] = { $geoip_disable: true };
  for (const [key, value] of Object.entries(event.properties)) {
    if (ALLOWED_PROPERTIES.has(key)) {
      properties[key] = value;
    }
  }
  return { uuid: event.uuid, event: event.event, timestamp: event.timestamp, properties };
}

/** Screen name only: IDs and search terms stay out. */
export function viewName(pathname: string): string {
  return pathname.split("/").filter(Boolean)[0] ?? "home";
}

function osName(): string {
  const platform = typeof navigator === "undefined" ? "" : navigator.platform;
  if (/Mac/i.test(platform)) return "darwin";
  if (/Win/i.test(platform)) return "win32";
  if (/Linux/i.test(platform)) return "linux";
  return "unknown";
}

/** Call only after the person said yes. */
export function startAnalytics({ userId, appVersion }: { userId: string; appVersion: string }) {
  const { posthogKey, posthogHost } = config;
  if (enabled || !posthogKey || !posthogHost) {
    return;
  }
  enabled = true;

  try {
    if (started) {
      posthog.opt_in_capturing({ captureEventName: false });
    } else {
      posthog.init(posthogKey, {
        api_host: posthogHost,
        bootstrap: { distinctID: userId, isIdentifiedID: true },
        before_send: sanitizeEvent,
        opt_out_capturing_by_default: false,
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        capture_performance: false,
        disable_session_recording: true,
        disable_surveys: true,
        disable_external_dependency_loading: true,
        advanced_disable_flags: true,
        // Must happen here: right after this hook posthog decides whether to start sending,
        // and an earlier "off" stored on this computer would keep events waiting.
        loaded: (client) => client.opt_in_capturing({ captureEventName: false }),
      });
      started = true;
    }
    const os = osName();
    posthog.register({
      app_platform: "electron",
      app_version: appVersion,
      os,
      platform: os,
      distribution: getDistributionChannel(),
      environment: process.env.NODE_ENV || "production",
    });
  } catch (error) {
    enabled = false;
    console.error("Analytics failed to start:", error);
    return;
  }
  analytics.track(AnalyticsEvents.APP_OPENED);
}

export function stopAnalytics(): void {
  enabled = false;
  if (started) {
    posthog.opt_out_capturing();
  }
}

/** Does nothing until startAnalytics has run. */
export const analytics = {
  track: (eventName: string, properties?: Record<string, unknown>): void => {
    if (!enabled) {
      return;
    }
    try {
      posthog.capture(eventName, properties);
    } catch (error) {
      console.error(`Analytics track error for event "${eventName}":`, error);
    }
  },

  pageView: (pathname: string): void => {
    analytics.track(AnalyticsEvents.PAGE_VIEW, { view_name: viewName(pathname) });
  },
};
