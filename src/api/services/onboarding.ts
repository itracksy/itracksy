import { count } from "drizzle-orm";
import db from "../db";
import { timeEntries } from "../db/schema";
import { getValue, setValue } from "./localStorage";
import { logger } from "../../helpers/logger";

const ONBOARDING_COMPLETED_KEY = "onboarding.completed";
const FIRST_TRACKING_SESSION_KEY = "analytics.firstTrackingSessionSent";

export async function isOnboardingCompleted(): Promise<boolean> {
  try {
    if (process.env.CI === "e2e") {
      return true;
    }
    const value = await getValue(ONBOARDING_COMPLETED_KEY);
    return value === "true";
  } catch (error) {
    logger.error("[Onboarding] Failed to read completed flag", { error });
    return false;
  }
}

export async function markOnboardingCompleted(): Promise<void> {
  await setValue(ONBOARDING_COMPLETED_KEY, "true");
  logger.info("[Onboarding] Marked completed");
}

export async function hasSentFirstTrackingSession(): Promise<boolean> {
  try {
    const value = await getValue(FIRST_TRACKING_SESSION_KEY);
    return value === "true";
  } catch {
    return false;
  }
}

export async function markFirstTrackingSessionSent(): Promise<void> {
  await setValue(FIRST_TRACKING_SESSION_KEY, "true");
}

/**
 * Existing installs (pre-onboarding wizard) should not be forced through the wizard.
 * If the user already has time entries, treat onboarding as done and suppress a
 * late first_tracking_session event.
 */
export async function migrateLegacyOnboardingState(): Promise<void> {
  try {
    const completed = await getValue(ONBOARDING_COMPLETED_KEY);
    if (completed === "true") {
      return;
    }

    const rows = await db.select({ value: count() }).from(timeEntries);
    const entryCount = Number(rows?.[0]?.value ?? 0);
    if (entryCount > 0) {
      await setValue(ONBOARDING_COMPLETED_KEY, "true");
      const firstSent = await getValue(FIRST_TRACKING_SESSION_KEY);
      if (firstSent !== "true") {
        await setValue(FIRST_TRACKING_SESSION_KEY, "true");
      }
      logger.info("[Onboarding] Legacy install detected — marked onboarding complete", {
        timeEntryCount: entryCount,
      });
    }
  } catch (error) {
    logger.error("[Onboarding] Legacy migration failed", { error });
  }
}
