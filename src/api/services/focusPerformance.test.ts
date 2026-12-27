/** @jest-environment node */
import { sql } from "drizzle-orm";
import db, { initializeDbClient } from "@/api/db";
import { getActivityHeatmapData } from "./activityHeatmap";
import { fillMissingDates, getFocusPerformanceByPeriod } from "./focusPerformance";

jest.mock("@/utils/paths", () => ({ getDatabasePath: () => ":memory:" }));

beforeAll(async () => {
  initializeDbClient();
  await db.run(sql`CREATE TABLE activities (
    timestamp INTEGER, duration INTEGER, user_id TEXT, is_focus_mode INTEGER,
    rating INTEGER, timeEntryId TEXT
  )`);
});

afterEach(async () => {
  jest.useRealTimers();
  await db.run(sql`DELETE FROM activities`);
});

async function recordSession(date: Date) {
  await db.run(
    sql`INSERT INTO activities VALUES (${date.getTime()}, 1860, 'test', 1, 1, 'session')`
  );
}

describe("local focus dates", () => {
  it.each([0, 23])("keeps a 31-minute session in the selected local day at %i:00", async (hour) => {
    const start = new Date(2025, 5, 1).getTime();
    const end = new Date(2025, 5, 1, 23, 59, 59).getTime();
    await recordSession(new Date(2025, 5, 1, hour, 15));
    const data = await getFocusPerformanceByPeriod(start, end, "test");
    expect(fillMissingDates(data, start, end, "daily")).toMatchObject([
      { date: "2025-06-01", totalSessions: 1, totalFocusTime: 1860 },
    ]);
  });

  it("includes the last local day when the range ends earlier in the day", () => {
    const start = new Date(2025, 0, 1, 18).getTime();
    const end = new Date(2025, 0, 2, 9).getTime();
    expect(fillMissingDates([], start, end, "daily").map((day) => day.date)).toEqual([
      "2025-01-01",
      "2025-01-02",
    ]);
  });

  it("groups Sunday and the following Monday into separate Monday-based weeks", async () => {
    const sunday = new Date(2025, 5, 1, 12);
    const monday = new Date(2025, 5, 2, 12);
    await recordSession(sunday);
    await recordSession(monday);
    const start = sunday.getTime();
    const end = monday.getTime();
    const data = await getFocusPerformanceByPeriod(start, end, "test", "weekly");
    expect(fillMissingDates(data, start, end, "weekly")).toMatchObject([
      { date: "2025-05-26", totalSessions: 1 },
      { date: "2025-06-02", totalSessions: 1 },
    ]);
  });

  it("counts each session in the local month across New Year", async () => {
    const first = new Date(2024, 11, 31, 23, 45);
    const last = new Date(2025, 0, 1, 0, 15);
    await recordSession(first);
    await recordSession(last);
    const start = first.getTime();
    const end = last.getTime();
    const data = await getFocusPerformanceByPeriod(start, end, "test", "monthly");
    expect(fillMissingDates(data, start, end, "monthly")).toMatchObject([
      { date: "2024-12", totalSessions: 1 },
      { date: "2025-01", totalSessions: 1 },
    ]);
  });

  it("breaks the streak on a missed day and counts today's first session", async () => {
    await recordSession(new Date(2025, 4, 31, 12));
    await recordSession(new Date(2025, 5, 1, 12));
    await recordSession(new Date(2025, 5, 3, 0, 15));
    jest.useFakeTimers({ now: new Date(2025, 5, 3, 1) });
    const heatmap = await getActivityHeatmapData("test", 1);
    expect(heatmap.days.at(-1)).toMatchObject({ date: "2025-06-03", activityCount: 1 });
    expect(heatmap.currentStreak).toBe(1);
    expect(heatmap.longestStreak).toBe(2);
  });

  it("keeps a streak through yesterday until today has a focus session", async () => {
    await recordSession(new Date(2025, 5, 1, 12));
    await recordSession(new Date(2025, 5, 2, 12));
    jest.useFakeTimers({ now: new Date(2025, 5, 3, 0, 5) });
    const heatmap = await getActivityHeatmapData("test", 1);
    expect(heatmap.days.at(-1)).toMatchObject({ date: "2025-06-03", focusHours: 0 });
    expect(heatmap.currentStreak).toBe(2);
    expect(heatmap.longestStreak).toBe(2);
  });
});
