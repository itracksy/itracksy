import { scrubBreadcrumb, scrubEvent, scrubString, scrubValue } from "./privacy";

describe("sentry privacy scrubbers", () => {
  test("redacts sensitive keys", () => {
    expect(scrubValue("Chrome — secret tab", "title")).toBe("[redacted]");
    expect(scrubValue("https://example.com/x", "url")).toBe("[redacted]");
  });

  test("scrubs urls embedded in strings", () => {
    expect(scrubString("failed https://evil.example/a path")).toContain("[url]");
    expect(scrubString("open /Users/owner/secret.txt")).toContain("[path]");
  });

  test("scrubs breadcrumbs and events", () => {
    const crumb = scrubBreadcrumb({
      message: "visit https://example.com",
      data: { title: "Private Window", ok: true },
    });
    expect(crumb?.message).toContain("[url]");
    expect(crumb?.data?.title).toBe("[redacted]");
    expect(crumb?.data?.ok).toBe(true);

    const event = scrubEvent({
      message: "boom https://example.com",
      extra: { windowTitle: "Inbox", count: 2 },
    });
    expect(event.message).toContain("[url]");
    expect(event.extra?.windowTitle).toBe("[redacted]");
    expect(event.extra?.count).toBe(2);
  });
});
