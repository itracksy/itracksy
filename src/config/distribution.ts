/**
 * Distribution channel helpers.
 *
 * Electron sets `process.mas` for Mac App Store builds and
 * `process.windowsStore` for Microsoft Store / AppX packages.
 * Store builds must not self-update; the store updates the app.
 *
 * Bake the channel at package time with `VITE_ITRACKSY_DISTRIBUTION`
 * / `ITRACKSY_DISTRIBUTION` (see `npm run make:mas` / `make:msix` and Vite `define`).
 */

export type DistributionChannel = "direct" | "mas" | "msix";

function readEnvDistribution(): DistributionChannel | undefined {
  const value = process.env.VITE_ITRACKSY_DISTRIBUTION || process.env.ITRACKSY_DISTRIBUTION;
  if (value === "mas" || value === "msix" || value === "direct") {
    return value;
  }
  return undefined;
}

function electronStoreFlags(): { mas: boolean; windowsStore: boolean } {
  const p = process as NodeJS.Process & { mas?: boolean; windowsStore?: boolean };
  return {
    mas: p.mas === true,
    windowsStore: p.windowsStore === true,
  };
}

export function getDistributionChannel(): DistributionChannel {
  const fromEnv = readEnvDistribution();
  if (fromEnv) {
    return fromEnv;
  }

  const flags = electronStoreFlags();
  if (flags.mas) {
    return "mas";
  }
  if (flags.windowsStore) {
    return "msix";
  }
  return "direct";
}

export function isStoreDistribution(): boolean {
  const channel = getDistributionChannel();
  return channel === "mas" || channel === "msix";
}

/** Direct GitHub downloads may self-update; store builds must not. */
export function shouldUseSelfUpdate(): boolean {
  return !isStoreDistribution();
}

/**
 * Core automatic window tracking relies on Accessibility / Screen Recording /
 * Apple Events APIs that are restricted under the Mac App Sandbox.
 * See docs/STORE_PUBLISHING.md for approval blockers.
 */
export function isAutomaticWindowTrackingLikelyBlocked(): boolean {
  return getDistributionChannel() === "mas";
}
