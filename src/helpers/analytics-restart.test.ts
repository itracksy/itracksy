import posthog from "posthog-js";
import { startAnalytics } from "./analytics";

jest.mock("../config/env", () => ({
  config: { posthogKey: "phc_restart", posthogHost: "https://posthog.test" },
}));

test("a new yes starts sending although an earlier run ended with a no", () => {
  localStorage.setItem("__ph_opt_in_out_phc_restart", "0");
  // posthog starts its queue right after the loaded hook, and only if it may capture by then.
  let mayCaptureAfterLoaded: boolean | undefined;
  const init = posthog.init.bind(posthog);
  jest.spyOn(posthog, "init").mockImplementation((key, options, name) =>
    init(
      key,
      {
        ...options,
        before_send: () => null,
        loaded: (client) => {
          options?.loaded?.(client);
          mayCaptureAfterLoaded = client.is_capturing();
        },
      },
      name
    )
  );

  startAnalytics({ userId: "random-id", appVersion: "1.2.3" });

  expect(mayCaptureAfterLoaded).toBe(true);
});
