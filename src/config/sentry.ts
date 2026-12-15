/**
 * Public Sentry client config (DSN is safe to commit).
 * Project: hunght/itracksy (Electron, EU).
 */

export const SENTRY_DSN =
  "https://1d087560bbe4c9a4b6ac3169c41fb5f5@o4512589545472000.ingest.de.sentry.io/4512608115228752";

/** Org / project for CLI source-map uploads (CI). */
export const SENTRY_ORG = "hunght";
export const SENTRY_PROJECT = "itracksy";
/** EU region host for @sentry/cli */
export const SENTRY_URL = "https://de.sentry.io";

export function buildSentryRelease(appVersion: string): string {
  return `itracksy@${appVersion}`;
}

/** Dev override: set SENTRY_ENABLE_DEV=1 or VITE_SENTRY_ENABLE_DEV=1 to send events while developing. */
export function isSentryDevForceEnabled(): boolean {
  // Vite bakes VITE_* into process.env via define for renderer/main bundles.
  const v = process.env.SENTRY_ENABLE_DEV || process.env.VITE_SENTRY_ENABLE_DEV || "";
  return v === "1" || v === "true";
}
