/**
 * Distribution channel helpers.
 *
 * - `direct`: GitHub Releases (macOS Developer ID + Windows Squirrel). Self-update on.
 * - `msix`: Microsoft Store package. Self-update off (store updates the app).
 *
 * Bake the channel at package time with `VITE_ITRACKSY_DISTRIBUTION` /
 * `ITRACKSY_DISTRIBUTION` (see `npm run make:msix` and Vite `define`).
 */

export type DistributionChannel = "direct" | "msix";

function readEnvDistribution(): DistributionChannel | undefined {
  const value = process.env.VITE_ITRACKSY_DISTRIBUTION || process.env.ITRACKSY_DISTRIBUTION;
  if (value === "msix" || value === "direct") {
    return value;
  }
  return undefined;
}

function isWindowsStoreProcess(): boolean {
  const p = process as NodeJS.Process & { windowsStore?: boolean };
  return p.windowsStore === true;
}

export function getDistributionChannel(): DistributionChannel {
  const fromEnv = readEnvDistribution();
  if (fromEnv) {
    return fromEnv;
  }
  if (isWindowsStoreProcess()) {
    return "msix";
  }
  return "direct";
}

export function isStoreDistribution(): boolean {
  return getDistributionChannel() === "msix";
}

/** Direct GitHub downloads may self-update; Microsoft Store builds must not. */
export function shouldUseSelfUpdate(): boolean {
  return !isStoreDistribution();
}
