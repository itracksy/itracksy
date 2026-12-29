import { z } from "zod";
import { protectedProcedure, t } from "../trpc";
import { readPrivacySettings, writePrivacySettings } from "../../main/privacy-settings";
import { setCrashReportsEnabled } from "../../helpers/sentry/init-main";

export const privacyRouter = t.router({
  get: protectedProcedure.query(() => readPrivacySettings()),

  set: protectedProcedure
    .input(
      z.object({ usageAnalytics: z.boolean().optional(), crashReports: z.boolean().optional() })
    )
    .mutation(({ input }) => {
      const settings = writePrivacySettings(input);
      setCrashReportsEnabled(settings.crashReports);
      return settings;
    }),
});
