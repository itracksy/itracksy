import { app } from "electron";
import fs from "fs";
import path from "path";

export interface PrivacySettings {
  /** null until the person has answered. Nothing is sent before a yes. */
  readonly usageAnalytics: boolean | null;
  readonly crashReports: boolean;
}

const DEFAULTS: PrivacySettings = { usageAnalytics: null, crashReports: true };

// A plain file, not the database: crash reporting starts before the database opens.
const settingsPath = () => path.join(app.getPath("userData"), "privacy.json");

export function readPrivacySettings(): PrivacySettings {
  let raw: string;
  try {
    raw = fs.readFileSync(settingsPath(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return DEFAULTS;
    return { ...DEFAULTS, crashReports: false };
  }
  try {
    const saved = JSON.parse(raw) as Partial<Record<keyof PrivacySettings, unknown>>;
    return {
      usageAnalytics: typeof saved.usageAnalytics === "boolean" ? saved.usageAnalytics : null,
      crashReports: saved.crashReports !== false,
    };
  } catch {
    // An unreadable choice counts as "no", and the usage question is asked again.
    return { ...DEFAULTS, crashReports: false };
  }
}

export function writePrivacySettings(change: Partial<PrivacySettings>): PrivacySettings {
  const next = { ...readPrivacySettings(), ...change };
  fs.writeFileSync(settingsPath(), JSON.stringify(next));
  return next;
}
