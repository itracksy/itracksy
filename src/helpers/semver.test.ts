import { isNewerVersion, parseSemver } from "./semver";

describe("semver helpers", () => {
  test("parses versions", () => {
    expect(parseSemver("v1.0.294")).toEqual([1, 0, 294]);
    expect(parseSemver("1.0.9")).toEqual([1, 0, 9]);
    expect(parseSemver("bad")).toBeNull();
  });

  test("detects newer versions correctly (not string compare)", () => {
    expect(isNewerVersion("1.0.294", "1.0.9")).toBe(true);
    expect(isNewerVersion("1.0.10", "1.0.9")).toBe(true);
    expect(isNewerVersion("1.0.9", "1.0.294")).toBe(false);
    expect(isNewerVersion("1.0.294", "1.0.294")).toBe(false);
    expect(isNewerVersion("2.0.0", "1.9.9")).toBe(true);
  });
});
