/**
 * Helpers for Microsoft Store (MSIX/AppX) packaging.
 * Identity values come from env — never hard-code secrets.
 */
export type StoreTarget = "none" | "msix";

export function resolveStoreTarget(): StoreTarget {
  const fromEnv = (process.env.ITRACKSY_STORE_TARGET || "").toLowerCase();
  if (fromEnv === "msix") {
    return "msix";
  }
  return "none";
}

export function getMsixIdentityFromEnv() {
  return {
    name: process.env.WINDOWS_STORE_IDENTITY_NAME || "Publisher.iTracksy",
    publisher: process.env.WINDOWS_STORE_PUBLISHER || "CN=00000000-0000-0000-0000-000000000000",
    publisherDisplayName:
      process.env.WINDOWS_STORE_PUBLISHER_DISPLAY_NAME || "iTracksy Publisher (placeholder)",
    applicationId: process.env.WINDOWS_STORE_APPLICATION_ID || "iTracksy",
    packageDisplayName: process.env.WINDOWS_STORE_PACKAGE_DISPLAY_NAME || "iTracksy",
  };
}
