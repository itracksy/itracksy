import posthog, { type CaptureResult } from "posthog-js";
import {
  AnalyticsEvents,
  analytics,
  sanitizeEvent,
  startAnalytics,
  stopAnalytics,
} from "./analytics";

jest.mock("../config/env", () => ({
  config: { posthogKey: "phc_test", posthogHost: "https://posthog.test" },
}));

const person = { userId: "random-id", appVersion: "1.2.3" };
const sent: CaptureResult[] = [];

beforeAll(() => {
  // Real posthog-js, so the test sees the fields it adds by itself.
  const init = posthog.init.bind(posthog);
  jest.spyOn(posthog, "init").mockImplementation((key, options, name) =>
    init(
      key,
      {
        ...options,
        before_send: (event) => {
          const result = sanitizeEvent(event);
          if (result) sent.push(result);
          return null;
        },
      },
      name
    )
  );
});

beforeEach(() => {
  stopAnalytics();
  sent.length = 0;
});

test("sends nothing before a yes", () => {
  analytics.track(AnalyticsEvents.FOCUS_SESSION_COMPLETED, { duration_seconds: 60 });
  analytics.pageView("/dashboard");
  expect(sent).toEqual([]);
  expect(posthog.init).not.toHaveBeenCalled();
});

test("sends feature events after a yes", () => {
  startAnalytics(person);
  analytics.track(AnalyticsEvents.FOCUS_SESSION_COMPLETED, { duration_seconds: 60 });
  expect(sent.map((event) => event.event)).toEqual(["app_opened", "focus_session_completed"]);
  expect(sent[1].properties).toMatchObject({
    distinct_id: "random-id",
    app_version: "1.2.3",
    duration_seconds: 60,
    $geoip_disable: true,
  });
});

test("carries no private field, even when one is passed in", () => {
  startAnalytics(person);
  analytics.track(AnalyticsEvents.NAVIGATION_ERROR, {
    view_name: "projects",
    error_message: "Cannot open /Users/someone/secret",
    path: "/projects/abc-project-id",
    title: "Private window",
    $set: { email: "someone@example.com" },
  });
  analytics.pageView("/projects/abc-project-id");
  const text = JSON.stringify(sent);
  expect(text).not.toMatch(
    /someone|secret|Private|abc-project-id|\$current_url|\$ip|\$referrer|\$screen|\$device_id|\$set/
  );
  expect(sent.at(-1)?.properties.view_name).toBe("projects");
});

test("drops events that are not on the list", () => {
  startAnalytics(person);
  sent.length = 0;
  analytics.track("something_new", { platform: "darwin" });
  expect(sent).toEqual([]);
});

test("stops at once when switched off, and starts again on a new yes", () => {
  startAnalytics(person);
  stopAnalytics();
  sent.length = 0;
  analytics.track(AnalyticsEvents.TRACKING_STARTED);
  posthog.capture(AnalyticsEvents.TRACKING_STARTED);
  expect(sent).toEqual([]);

  startAnalytics(person);
  expect(sent.map((event) => event.event)).toEqual(["app_opened"]);
});
