import { eachDayOfInterval, eachMonthOfInterval, eachWeekOfInterval, format } from "date-fns";
import db from "../db";
import { activities, timeEntries } from "../db/schema";
import { gte, lte, and, eq, sql, type SQL } from "drizzle-orm";

export type FocusPerformancePeriod = "daily" | "weekly" | "monthly";

export interface FocusPerformanceDataPoint {
  date: string;
  totalFocusTime: number; // in seconds
  productiveTime: number; // in seconds
  totalSessions: number;
  productivityPercentage: number;
  averageSessionDuration: number; // in seconds
}

export const getFocusPerformanceByPeriod = async (
  startDate: number,
  endDate: number,
  userId: string,
  period: FocusPerformancePeriod = "daily",
  boardId?: string
): Promise<FocusPerformanceDataPoint[]> => {
  const startOfPeriod = new Date(startDate);
  startOfPeriod.setHours(0, 0, 0, 0);

  const endOfPeriod = new Date(endDate);
  endOfPeriod.setHours(23, 59, 59, 999);

  // Convert each activity at its own local offset, including dates across a DST change.
  const localTime = sql`${activities.timestamp} / 1000, 'unixepoch', 'localtime'`;
  let dateExpr: SQL<string>;
  switch (period) {
    case "daily":
      dateExpr = sql`date(${localTime})`;
      break;
    case "weekly":
      // Find the Sunday on or after this date, then step back to Monday.
      dateExpr = sql`date(${localTime}, 'weekday 0', '-6 days')`;
      break;
    case "monthly":
      dateExpr = sql`strftime('%Y-%m', ${localTime})`;
      break;
  }

  // Build query conditions
  const conditions: SQL[] = [
    gte(activities.timestamp, startOfPeriod.getTime()),
    lte(activities.timestamp, endOfPeriod.getTime()),
    eq(activities.userId, userId),
  ];

  // Add board filter if specified
  if (boardId) {
    conditions.push(eq(timeEntries.boardId, boardId));
  }

  // Get focus time data grouped by period
  const query = db
    .select({
      date: dateExpr,
      totalFocusTime: sql<number>`SUM(CASE WHEN ${activities.isFocusMode} = 1 THEN ${activities.duration} ELSE 0 END)`,
      productiveTime: sql<number>`SUM(CASE WHEN ${activities.isFocusMode} = 1 AND ${activities.rating} = 1 THEN ${activities.duration} ELSE 0 END)`,
      totalSessions: sql<number>`COUNT(DISTINCT CASE WHEN ${activities.isFocusMode} = 1 THEN ${activities.timeEntryId} ELSE NULL END)`,
    })
    .from(activities);

  // Join with timeEntries if filtering by board
  if (boardId) {
    query.leftJoin(timeEntries, eq(activities.timeEntryId, timeEntries.id));
  }

  const focusData = await query
    .where(and(...conditions))
    .groupBy(dateExpr)
    .orderBy(dateExpr);

  // Transform the data and calculate additional metrics
  return focusData.map((item) => {
    const totalFocusTime = Number(item.totalFocusTime || 0);
    const productiveTime = Number(item.productiveTime || 0);
    const totalSessions = Number(item.totalSessions || 0);

    const productivityPercentage =
      totalFocusTime > 0 ? Math.round((productiveTime / totalFocusTime) * 100) : 0;

    const averageSessionDuration =
      totalSessions > 0 ? Math.round(totalFocusTime / totalSessions) : 0;

    return {
      date: String(item.date),
      totalFocusTime,
      productiveTime,
      totalSessions,
      productivityPercentage,
      averageSessionDuration,
    };
  });
};

// Helper function to generate date labels for empty periods
const generateDateRange = (
  startDate: number,
  endDate: number,
  period: FocusPerformancePeriod
): string[] => {
  if (startDate > endDate) return [];

  const interval = { start: startDate, end: endDate };
  switch (period) {
    case "daily":
      return eachDayOfInterval(interval).map((day) => format(day, "yyyy-MM-dd"));
    case "weekly":
      return eachWeekOfInterval(interval, { weekStartsOn: 1 }).map((day) =>
        format(day, "yyyy-MM-dd")
      );
    case "monthly":
      return eachMonthOfInterval(interval).map((month) => format(month, "yyyy-MM"));
  }
};

// Fill missing dates with zero values
export const fillMissingDates = (
  data: FocusPerformanceDataPoint[],
  startDate: number,
  endDate: number,
  period: FocusPerformancePeriod
): FocusPerformanceDataPoint[] => {
  const allDates = generateDateRange(startDate, endDate, period);
  const dataMap = new Map(data.map((item) => [item.date, item]));

  return allDates.map((date) => {
    return (
      dataMap.get(date) || {
        date,
        totalFocusTime: 0,
        productiveTime: 0,
        totalSessions: 0,
        productivityPercentage: 0,
        averageSessionDuration: 0,
      }
    );
  });
};
