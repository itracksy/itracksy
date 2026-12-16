import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Monitor, Play, Shield, Sparkles } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { trpcClient } from "@/utils/trpc";
import { AnalyticsEvents, analytics } from "@/helpers/analytics";

type StepId = "welcome" | "setup" | "tracking";

const STEPS: StepId[] = ["welcome", "setup", "tracking"];

function platformLabel(platform: string | undefined): string {
  if (platform === "win32") return "Windows";
  if (platform === "darwin") return "macOS";
  if (platform === "linux") return "Linux";
  return "your computer";
}

export function OnboardingWizard() {
  const queryClient = useQueryClient();
  const [stepIndex, setStepIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [startedTracked, setStartedTracked] = useState(false);
  const [completing, setCompleting] = useState(false);

  const { data: status, isLoading } = useQuery({
    queryKey: ["onboardingStatus"],
    queryFn: () => trpcClient.onboarding.getStatus.query(),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (isLoading || !status) return;
    if (!status.completed) {
      setOpen(true);
    }
  }, [isLoading, status]);

  useEffect(() => {
    if (open && !startedTracked) {
      analytics.track(AnalyticsEvents.ONBOARDING_STARTED, {
        platform: status?.platform || "unknown",
      });
      setStartedTracked(true);
    }
  }, [open, startedTracked, status?.platform]);

  const step = STEPS[stepIndex];
  const isWindows = status?.platform === "win32";
  const isMac = status?.platform === "darwin";

  const setupCopy = useMemo(() => {
    if (isWindows) {
      return {
        title: "Set up Windows tracking",
        body: "iTracksy tracks which apps you use so you can see where time goes. On Windows, no special OS permissions are required for basic app tracking. Keep the tray icon visible so you can pause or open the app anytime.",
        bullets: [
          "Look for the iTracksy icon in the system tray (near the clock)",
          "Allow notifications when Windows asks — used for focus reminders and your weekly summary",
          "You can change notification preferences later in Settings",
        ],
      };
    }
    if (isMac) {
      return {
        title: "Permissions for accurate tracking",
        body: "On macOS, Accessibility and Screen Recording let iTracksy read browser URLs and active windows. You can grant them now from System Settings, or skip and do it later.",
        bullets: [
          "Accessibility — detect the active app and window title",
          "Screen Recording — read browser URLs for web activity",
          "You can skip and enable these later from Settings",
        ],
      };
    }
    return {
      title: "Set up tracking",
      body: "iTracksy runs in the background and records which apps you use. Use the tray menu to pause tracking or open the dashboard.",
      bullets: [
        "Keep the tray icon handy for pause / resume",
        "Turn notifications on for weekly summaries and focus reminders",
        "Adjust anything later in Settings",
      ],
    };
  }, [isWindows, isMac]);

  const finish = async () => {
    if (completing) return;
    setCompleting(true);
    try {
      await trpcClient.onboarding.complete.mutate({
        startTracking: true,
        platform: status?.platform,
      });
      await queryClient.invalidateQueries({ queryKey: ["onboardingStatus"] });
      setOpen(false);
    } catch (error) {
      console.error("Failed to complete onboarding", error);
    } finally {
      setCompleting(false);
    }
  };

  if (!open) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent
        className="sm:max-w-lg [&>button]:hidden"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl">
            {step === "welcome" && (
              <>
                <Sparkles className="h-5 w-5" />
                Welcome to iTracksy
              </>
            )}
            {step === "setup" && (
              <>
                <Shield className="h-5 w-5" />
                {setupCopy.title}
              </>
            )}
            {step === "tracking" && (
              <>
                <Play className="h-5 w-5" />
                Start your first tracking session
              </>
            )}
          </DialogTitle>
          <DialogDescription>
            Step {stepIndex + 1} of {STEPS.length} · {platformLabel(status?.platform)}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {step === "welcome" && (
            <>
              <p className="text-sm text-muted-foreground">
                iTracksy helps you see where your time goes and stay focused. A quick setup gets
                tracking running on {platformLabel(status?.platform)}.
              </p>
              <ul className="space-y-2 text-sm">
                <li className="flex items-start gap-2">
                  <Monitor className="mt-0.5 h-4 w-4 shrink-0" />
                  Automatic app activity tracking in the background
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  Focus sessions, reports, and a weekly summary
                </li>
              </ul>
            </>
          )}

          {step === "setup" && (
            <>
              <p className="text-sm text-muted-foreground">{setupCopy.body}</p>
              <ul className="space-y-2 text-sm">
                {setupCopy.bullets.map((bullet) => (
                  <li key={bullet} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    {bullet}
                  </li>
                ))}
              </ul>
            </>
          )}

          {step === "tracking" && (
            <>
              <p className="text-sm text-muted-foreground">
                Ready when you are. Starting tracking records which apps you use — never page titles
                or URLs in analytics. You can pause anytime from the tray.
              </p>
              <div className="rounded-md border bg-muted/40 p-3 text-sm">
                Tip: after this step, open the dashboard to see live activity.
              </div>
            </>
          )}
        </div>

        <DialogFooter className="flex-row justify-between gap-2 sm:justify-between">
          <Button
            variant="ghost"
            disabled={stepIndex === 0 || completing}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
          >
            Back
          </Button>
          <div className="flex gap-2">
            {step !== "tracking" ? (
              <Button onClick={() => setStepIndex((i) => Math.min(STEPS.length - 1, i + 1))}>
                Continue
              </Button>
            ) : (
              <Button onClick={finish} disabled={completing}>
                {completing ? "Starting…" : "Start tracking"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
