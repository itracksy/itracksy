import { format } from "date-fns";
import db from "../db";
import { activities } from "../db/schema";
import { gte, lte, and, eq, sql } from "drizzle-orm";

export interface DailyActivityData {
  date: string; // YYYY-MM-DD
  focusHours: number;
  activityCount: number;
  level: 0 | 1 | 2 | 3 | 4; // 0 = no activity, 1-4 = intensity levels
}

export interface ActivityHeatmapData {
  days: DailyActivityData[];
  totalFocusHours: number;
  totalActivityCount: number;
  averageDailyHours: number;
  longestStreak: number;
  currentStreak: number;
}

// Calculate intensity level based on focus hours
const calculateLevel = (focusHours: number): 0 | 1 | 2 | 3 | 4 => {
  if (focusHours === 0) return 0;
  if (focusHours < 2) return 1; // Light: 0-2 hours
  if (focusHours < 4) return 2; // Medium: 2-4 hours
  if (focusHours < 6) return 3; // Dark: 4-6 hours
  return 4; // Very dark: 6+ hours
};

// The heatmap includes every local day in order, through today.
const calculateStreaks = (
  days: readonly DailyActivityData[]
): { longest: number; current: number } => {
  let longest = 0;
  let current = 0;
  for (const [index, day] of days.entries()) {
    if (day.focusHours > 0) {
      current++;
      longest = Math.max(longest, current);
    } else if (index < days.length - 1) {
      // A gap breaks the streak only after the day ends.
      current = 0;
    }
  }
  return { longest, current };
};

export const getActivityHeatmapData = async (
  userId: string,
  months: number = 3
): Promise<ActivityHeatmapData> => {
  // Calculate date range
  const endDate = new Date();
  endDate.setHours(23, 59, 59, 999);

  const startDate = new Date();
  startDate.setMonth(startDate.getMonth() - months);
  startDate.setHours(0, 0, 0, 0);

  const dateExpr = sql<string>`date(${activities.timestamp} / 1000, 'unixepoch', 'localtime')`;

  const dailyData = await db
    .select({
      date: dateExpr,
      totalSeconds: sql<number>`SUM(CASE WHEN ${activities.isFocusMode} = 1 THEN ${activities.duration} ELSE 0 END)`,
      activityCount: sql<number>`COUNT(*)`,
    })
    .from(activities)
    .where(
      and(
        gte(activities.timestamp, startDate.getTime()),
        lte(activities.timestamp, endDate.getTime()),
        eq(activities.userId, userId)
      )
    )
    .groupBy(dateExpr)
    .orderBy(dateExpr);

  // Create a map of all days in the range
  const daysMap = new Map<string, DailyActivityData>();

  // Initialize all days with zero values
  const currentDate = new Date(startDate);
  while (currentDate <= endDate) {
    const dateStr = format(currentDate, "yyyy-MM-dd");
    daysMap.set(dateStr, {
      date: dateStr,
      focusHours: 0,
      activityCount: 0,
      level: 0,
    });
    currentDate.setDate(currentDate.getDate() + 1);
  }

  // Fill in actual data
  for (const row of dailyData) {
    const dateStr = String(row.date);
    const focusHours = Number(row.totalSeconds || 0) / 3600;
    const activityCount = Number(row.activityCount || 0);

    daysMap.set(dateStr, {
      date: dateStr,
      focusHours: Math.round(focusHours * 100) / 100,
      activityCount,
      level: calculateLevel(focusHours),
    });
  }

  // Convert to array and sort by date
  const days = Array.from(daysMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  // Calculate totals
  const totalFocusHours = days.reduce((sum, day) => sum + day.focusHours, 0);
  const totalActivityCount = days.reduce((sum, day) => sum + day.activityCount, 0);
  const daysWithActivity = days.filter((d) => d.focusHours > 0).length;
  const averageDailyHours = daysWithActivity > 0 ? totalFocusHours / daysWithActivity : 0;

  // Calculate streaks
  const { longest, current } = calculateStreaks(days);

  return {
    days,
    totalFocusHours: Math.round(totalFocusHours * 100) / 100,
    totalActivityCount,
    averageDailyHours: Math.round(averageDailyHours * 100) / 100,
    longestStreak: longest,
    currentStreak: current,
  };
};
