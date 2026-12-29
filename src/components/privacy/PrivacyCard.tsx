import { EyeOff } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { usePrivacySettings } from "@/hooks/usePrivacySettings";

export function PrivacyCard() {
  const { settings, change, isPending } = usePrivacySettings();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <EyeOff className="h-5 w-5" />
          Privacy
        </CardTitle>
        <CardDescription>
          Your tracked apps, window titles and websites stay on this computer.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <Label htmlFor="usage-analytics">Share how I use iTracksy</Label>
            <p className="text-sm text-muted-foreground">
              A random ID, the app version, your operating system and which features you use.
            </p>
          </div>
          <Switch
            id="usage-analytics"
            checked={settings?.usageAnalytics === true}
            disabled={!settings || isPending}
            onCheckedChange={(usageAnalytics) => change({ usageAnalytics })}
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <Label htmlFor="crash-reports">Send crash reports</Label>
            <p className="text-sm text-muted-foreground">
              Error details without window titles or websites. Switching this back on may need a
              restart.
            </p>
          </div>
          <Switch
            id="crash-reports"
            checked={settings?.crashReports === true}
            disabled={!settings || isPending}
            onCheckedChange={(crashReports) => change({ crashReports })}
          />
        </div>
      </CardContent>
    </Card>
  );
}
