/** @jest-environment node */
import fs from "fs";
import os from "os";
import path from "path";
import { readPrivacySettings, writePrivacySettings } from "./privacy-settings";

let mockDir = "";
jest.mock("electron", () => ({ app: { getPath: () => mockDir } }));

beforeEach(() => {
  mockDir = fs.mkdtempSync(path.join(os.tmpdir(), "itracksy-privacy-"));
});

test("usage data starts unanswered", () => {
  expect(readPrivacySettings()).toEqual({ usageAnalytics: null, crashReports: true });
});

test("keeps each choice when the other one changes", () => {
  writePrivacySettings({ usageAnalytics: false });
  writePrivacySettings({ crashReports: false });
  expect(readPrivacySettings()).toEqual({ usageAnalytics: false, crashReports: false });
});

test("sends nothing when the saved choice cannot be read", () => {
  fs.writeFileSync(path.join(mockDir, "privacy.json"), "{broken");
  expect(readPrivacySettings()).toEqual({ usageAnalytics: null, crashReports: false });
});
