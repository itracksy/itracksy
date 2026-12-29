import { useToast } from "@/hooks/use-toast";
import BaseLayout from "@/layouts/BaseLayout";
import { Outlet, createRootRoute, useMatches, ErrorComponentProps } from "@tanstack/react-router";
import { ConfirmationDialogProvider } from "@/components/providers/ConfirmationDialog";
import { AnalyticsEvents, analytics, viewName } from "@/helpers/analytics";
import { useEffect } from "react";

function ErrorComponent({ error }: ErrorComponentProps) {
  const { toast } = useToast();
  const err = error as Error;

  useEffect(() => {
    console.error("[ErrorComponent]", err);

    // The message can hold private text, so only the screen name is sent.
    analytics.track(AnalyticsEvents.NAVIGATION_ERROR, {
      view_name: viewName(window.location.pathname),
    });

    toast({
      variant: "destructive",
      title: "Error",
      description: err.message,
    });
  }, [err, toast]);

  return <Root />;
}

export const RootRoute = createRootRoute({
  component: Root,
  beforeLoad: ({ location }) => {
    analytics.pageView(location.pathname);
  },
  errorComponent: ErrorComponent,
});

function Root() {
  const matches = useMatches();
  const isFullScreenRoute = matches.some((match) => match.pathname === "/raining-letters");

  return (
    <ConfirmationDialogProvider>
      {isFullScreenRoute ? (
        <Outlet />
      ) : (
        <BaseLayout>
          <Outlet />
        </BaseLayout>
      )}
    </ConfirmationDialogProvider>
  );
}
