import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { trpcClient } from "@/utils/trpc";
import { startAnalytics, stopAnalytics } from "@/helpers/analytics";
import { getAppVersion } from "@/helpers/version";

const QUERY_KEY = ["privacy.get"];

export function usePrivacySettings() {
  const queryClient = useQueryClient();
  const { data: settings } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => trpcClient.privacy.get.query(),
    staleTime: Infinity,
  });

  const { mutate: change, isPending } = useMutation({
    mutationFn: async (input: { usageAnalytics?: boolean; crashReports?: boolean }) => {
      // Stop first, so a failed save can never keep sending.
      if (input.usageAnalytics === false) stopAnalytics();
      return trpcClient.privacy.set.mutate(input);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(QUERY_KEY, saved);
      void applyUsageAnalytics(saved.usageAnalytics);
    },
    onError: (error) => {
      console.error("Failed to save the privacy setting", error);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });

  return { settings, change, isPending };
}

export async function applyUsageAnalytics(allowed: boolean | null): Promise<void> {
  if (!allowed) {
    stopAnalytics();
    return;
  }
  const [userId, appVersion] = await Promise.all([
    trpcClient.user.getCurrrentUserId.query(),
    getAppVersion().catch(() => "unknown"),
  ]);
  startAnalytics({ userId, appVersion });
}
