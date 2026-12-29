import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { applyUsageAnalytics, usePrivacySettings } from "@/hooks/usePrivacySettings";
import { trpcClient } from "@/utils/trpc";

/** Asks once, after the first-run setup or after an update from a version that never asked. */
export function UsageDataPrompt() {
  const { settings, change, isPending } = usePrivacySettings();
  const { data: onboarding } = useQuery({
    queryKey: ["onboardingStatus"],
    queryFn: () => trpcClient.onboarding.getStatus.query(),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  const saved = settings?.usageAnalytics;
  useEffect(() => {
    if (saved) void applyUsageAnalytics(saved);
  }, [saved]);

  if (!onboarding?.completed || saved !== null) {
    return null;
  }

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent
        className="[&>button]:hidden"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Share how you use iTracksy?</DialogTitle>
          <DialogDescription>It helps us see which features are worth improving.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <p>
            <strong>Sent:</strong> a random ID, the app version, your operating system, and which
            features you use, such as finishing a focus session.
          </p>
          <p>
            <strong>Never sent:</strong> app names, window titles, websites, project names or your
            location.
          </p>
          <p className="text-muted-foreground">
            You can change this at any time in Settings, under System.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="outline"
            disabled={isPending}
            onClick={() => change({ usageAnalytics: false })}
          >
            No, don&apos;t share
          </Button>
          <Button
            variant="outline"
            disabled={isPending}
            onClick={() => change({ usageAnalytics: true })}
          >
            Yes, share
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
