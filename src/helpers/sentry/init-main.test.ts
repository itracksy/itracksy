/** @jest-environment node */
import * as Sentry from "@sentry/electron/main";
import { readPrivacySettings } from "../../main/privacy-settings";
import { initSentryMain } from "./init-main";

jest.mock("@sentry/electron/main", () => ({ init: jest.fn(), getClient: jest.fn() }));
jest.mock("electron", () => ({ app: { isPackaged: true, getVersion: () => "1.2.3" } }));
jest.mock("../../main/privacy-settings", () => ({
  readPrivacySettings: jest.fn(() => ({ usageAnalytics: null, crashReports: true })),
}));

test("does not start when crash reports are off", () => {
  jest
    .mocked(readPrivacySettings)
    .mockReturnValueOnce({ usageAnalytics: null, crashReports: false });
  initSentryMain();
  expect(Sentry.init).not.toHaveBeenCalled();
});

test("the app still opens when crash reporting fails to start", () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.mocked(Sentry.init).mockImplementationOnce(() => {
    throw new Error("Sentry Electron SDK requires Electron 35 or higher");
  });
  expect(() => initSentryMain()).not.toThrow();
});
