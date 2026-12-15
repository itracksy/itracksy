/**
 * Helpers for Mac App Store / Microsoft Store packaging targets.
 * Identity and certificate values come from env — never hard-code secrets.
 */
import fs from "node:fs";
import path from "node:path";

export type StoreTarget = "none" | "mas" | "msix";

export function resolveStoreTarget(): StoreTarget {
  const fromEnv = (process.env.ITRACKSY_STORE_TARGET || "").toLowerCase();
  if (fromEnv === "mas" || fromEnv === "msix") {
    return fromEnv;
  }

  // electron-forge passes `--platform=mas`
  const platformIdx = process.argv.indexOf("--platform");
  if (platformIdx >= 0) {
    const platform = process.argv[platformIdx + 1];
    if (platform === "mas") {
      return "mas";
    }
  }

  return "none";
}

export function resolveMasProvisioningProfile(): string | undefined {
  const fromEnv = process.env.MAS_PROVISIONING_PROFILE?.trim();
  if (fromEnv && fs.existsSync(fromEnv)) {
    return fromEnv;
  }
  const placeholder = path.join(__dirname, "store", "embedded.provisionprofile");
  if (fs.existsSync(placeholder)) {
    return placeholder;
  }
  return undefined;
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

export function shouldSkipCodesign(): boolean {
  return (
    process.env.MAS_SKIP_SIGN === "1" ||
    process.env.STORE_SKIP_SIGN === "1" ||
    process.env.CSC_IDENTITY_AUTO_DISCOVERY === "false"
  );
}
