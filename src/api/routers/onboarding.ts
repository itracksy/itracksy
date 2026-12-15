import { z } from "zod";
import { protectedProcedure, t } from "../trpc";
import { isOnboardingCompleted, markOnboardingCompleted } from "../services/onboarding";
import { startTracking } from "../services/trackingIntervalActivity";
import { sendAnalyticsEvent } from "../../helpers/ipc/analytics/analytics-sender";
import { logger } from "../../helpers/logger";

export const onboardingRouter = t.router({
  getStatus: protectedProcedure.query(async () => {
    const completed = await isOnboardingCompleted();
    return {
      completed,
      platform: process.platform,
    };
  }),

  complete: protectedProcedure
    .input(
      z
        .object({
          startTracking: z.boolean().optional(),
          platform: z.string().optional(),
        })
        .optional()
    )
    .mutation(async ({ input }) => {
      const alreadyDone = await isOnboardingCompleted();
      await markOnboardingCompleted();

      if (!alreadyDone) {
        sendAnalyticsEvent("onboarding_completed", {
          platform: input?.platform || process.platform,
        });
      }

      if (input?.startTracking !== false) {
        try {
          await startTracking();
        } catch (error) {
          logger.error("[Onboarding] Failed to start tracking after complete", { error });
        }
      }

      return { success: true };
    }),
});
