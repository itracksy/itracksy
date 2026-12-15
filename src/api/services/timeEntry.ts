import { eq, desc, and, isNull, isNotNull, sql, gte, lte } from "drizzle-orm";
import { timeEntries, items, activities, boards, categories } from "../db/schema";
import { nanoid } from "nanoid";
import db from "../db";
import { TimeEntryWithRelations } from "@/types/projects";
import { sendClockUpdate } from "../../helpers/ipc/clock/clock-listeners";
import { showClockWindow } from "../../main/windows/clock";
import { getTray } from "../../main";
import { isClockVisibilityEnabled } from "./userSettings";
import { logger } from "../../helpers/logger";

export type TimeEntry = typeof timeEntries.$inferSelect;
export type TimeEntryInsert = typeof timeEntries.$inferInsert;
type Item = typeof items.$inferSelect;

export async function getActiveTimeEntry(userId: string) {
  const entry = await db.query.timeEntries.findFirst({
    where: and(isNull(timeEntries.endTime), eq(timeEntries.userId, userId)),
    with: {
      item: true,
    },
  });
  return entry ?? null;
}

export async function createTimeEntry(
  timeEntry: Omit<TimeEntryInsert, "id" | "userId">,
  userId: string
): Promise<TimeEntry> {
  const id = nanoid();
  const entry = {
    ...timeEntry,
    id,
    userId,
    createdAt: Date.now(),
  };

  // Calculate duration if end time is provided
  if (entry.endTime) {
    const startTime = new Date(entry.startTime).getTime();
    const endTime = new Date(entry.endTime).getTime();
    entry.duration = Math.floor((endTime - startTime) / 1000); // Convert ms to seconds
  }

  const created = await db
    .insert(timeEntries)
    .values(entry)
    .onConflictDoUpdate({
      target: timeEntries.id,
      set: entry,
    })
    .returning();

  // Show clock window when a new session starts (only if it doesn't have an endTime)
  if (!entry.endTime) {
    try {
      // Check if clock visibility is enabled in settings before showing
      const isClockEnabled = await isClockVisibilityEnabled();
      if (isClockEnabled) {
        showClockWindow();
      }
    } catch (error) {
      console.error("Failed to show clock window:", error);
      // Don't throw error here to avoid breaking the time entry creation
    }
  }

  try {
    const { refreshSessionShellControls } = await import("../../main/session-shell-controls");
    await refreshSessionShellControls();
  } catch (error) {
    logger.error("[TimeEntry] Failed to refresh shell controls after create", { error });
  }

  // Anonymous usage: focus session started (no titles/URLs)
  if (!entry.endTime && entry.isFocusMode) {
    try {
      const { sendAnalyticsEvent } = await import("../../helpers/ipc/analytics/analytics-sender");
      sendAnalyticsEvent("focus_session_started", {
        target_duration_seconds: entry.targetDuration ?? null,
      });
    } catch (error) {
      logger.error("[TimeEntry] Failed to emit focus_session_started", { error });
    }
  }

  return created[0];
}

export async function updateTimeEntry(
  id: string,
  timeEntry: Partial<TimeEntryInsert>
): Promise<TimeEntry> {
  let wasRunningEntry = false;

  // If endTime is being updated, calculate the duration
  if (timeEntry.endTime) {
    const entry = await db
      .select({
        startTime: timeEntries.startTime,
        endTime: timeEntries.endTime,
      })
      .from(timeEntries)
      .where(eq(timeEntries.id, id))
      .limit(1);

    if (entry[0]) {
      wasRunningEntry = entry[0].endTime == null;
      const startTime = new Date(entry[0].startTime).getTime();
      const endTime = new Date(timeEntry.endTime).getTime();
      const duration = Math.floor((endTime - startTime) / 1000); // Convert ms to seconds
      timeEntry.duration = duration;
    }
  }

  const updated = await db
    .update(timeEntries)
    .set(timeEntry)
    .where(eq(timeEntries.id, id))
    .returning();

  // If endTime is set (session stopped), send update to clock window
  if (timeEntry.endTime) {
    try {
      if (wasRunningEntry) {
        const { clearPausedSession } = await import("./sessionPause");
        clearPausedSession();
      }

      // Send clock update to notify that the session has stopped
      await sendClockUpdate({
        activeEntry: null, // No active entry since it was stopped
        currentTime: Date.now(),
        action: "stop",
        timestamp: Date.now(),
      });

      // Clear tray title when session stops
      const tray = getTray();
      if (tray) {
        tray.setTitle("");
      }
    } catch (error) {
      console.error("Failed to send clock update:", error);
      // Don't throw error here to avoid breaking the time entry update
    }

    if (wasRunningEntry && updated[0]) {
      try {
        await emitSessionCompletedAnalytics(updated[0]);
      } catch (error) {
        logger.error("[TimeEntry] Failed to emit session completed analytics", { error });
      }
    }
  }

  try {
    const { refreshSessionShellControls } = await import("../../main/session-shell-controls");
    await refreshSessionShellControls();
  } catch (error) {
    logger.error("[TimeEntry] Failed to refresh shell controls after update", { error });
  }

  return updated[0];
}

/**
 * Emit session_completed (+ focus_session_completed) with duration and
 * category/rating counts only — never titles or URLs.
 */
async function emitSessionCompletedAnalytics(entry: TimeEntry): Promise<void> {
  const { sendAnalyticsEvent } = await import("../../helpers/ipc/analytics/analytics-sender");
  const activityList = await getActivitiesForTimeEntry({ timeEntryId: entry.id });

  const distinctCategoryIds = new Set<string>();
  let categorizedCount = 0;
  let uncategorizedCount = 0;
  const ratingCounts: Record<string, number> = {
    productive: 0,
    neutral: 0,
    distracting: 0,
    unclassified: 0,
  };

  for (const activity of activityList) {
    if (activity.categoryId) {
      distinctCategoryIds.add(activity.categoryId);
      categorizedCount += 1;
    } else {
      uncategorizedCount += 1;
    }

    if (activity.rating === 1) {
      ratingCounts.productive += 1;
    } else if (activity.rating === 0) {
      ratingCounts.neutral += 1;
    } else if (activity.rating === -1) {
      ratingCounts.distracting += 1;
    } else {
      ratingCounts.unclassified += 1;
    }
  }

  const props = {
    duration_seconds: entry.duration ?? 0,
    is_focus_mode: !!entry.isFocusMode,
    activity_count: activityList.length,
    category_counts: {
      distinct: distinctCategoryIds.size,
      categorized: categorizedCount,
      uncategorized: uncategorizedCount,
    },
    rating_counts: ratingCounts,
  };

  sendAnalyticsEvent("session_completed", props);

  if (entry.isFocusMode) {
    sendAnalyticsEvent("focus_session_completed", {
      duration_seconds: props.duration_seconds,
      activity_count: props.activity_count,
      rating_counts: ratingCounts,
    });
  }
}

export async function deleteTimeEntry(id: string): Promise<void> {
  await db.delete(timeEntries).where(eq(timeEntries.id, id));
}

export async function extendActiveSession(
  userId: string,
  minutesToAdd: number
): Promise<TimeEntry | null> {
  const activeEntry = await getActiveTimeEntry(userId);

  if (!activeEntry || activeEntry.endTime) {
    return null; // No active session to extend
  }

  const currentTargetDuration = activeEntry.targetDuration ?? 0;
  const newTargetDuration = currentTargetDuration + minutesToAdd;

  const updated = await updateTimeEntry(activeEntry.id, {
    targetDuration: newTargetDuration,
    // Reset notification flag so new warning can be sent for extended time
    notificationSentAt: null,
  });

  return updated;
}

export async function getTimeEntriesForItem(itemId: string): Promise<TimeEntry[]> {
  return await db
    .select()
    .from(timeEntries)
    .where(eq(timeEntries.itemId, itemId))
    .orderBy(desc(timeEntries.startTime));
}

export async function getTimeEntriesForBoard(boardId: string) {
  return await db.query.timeEntries.findMany({
    where: eq(timeEntries.boardId, boardId),
    with: {
      item: true,
    },
    orderBy: desc(timeEntries.startTime),
  });
}

export async function getLastTimeEntry(userId: string) {
  const entry = await db.query.timeEntries.findFirst({
    where: and(eq(timeEntries.userId, userId), isNotNull(timeEntries.endTime)),
    orderBy: desc(timeEntries.startTime),
    with: {
      item: true,
    },
  });
  return entry ?? null;
}

export async function getLastWorkingTimeEntry(userId: string) {
  const entry = await db.query.timeEntries.findFirst({
    where: and(
      eq(timeEntries.userId, userId),
      eq(timeEntries.isFocusMode, true),
      isNotNull(timeEntries.endTime)
    ),
    orderBy: desc(timeEntries.startTime),
    with: {
      item: true,
    },
  });

  return entry ?? null; // Ensure we always return null instead of undefined
}

export async function getLastSessionByMode(userId: string, isFocusMode: boolean) {
  const entry = await db.query.timeEntries.findFirst({
    where: and(
      eq(timeEntries.userId, userId),
      eq(timeEntries.isFocusMode, isFocusMode),
      isNotNull(timeEntries.endTime)
    ),
    orderBy: desc(timeEntries.startTime),
    with: {
      item: true,
    },
  });

  return entry ?? null;
}

export async function getTimeEntries({
  userId,
  boardId,
  page = 1,
  limit = 20,
}: {
  userId: string;
  boardId?: string;
  page?: number;
  limit?: number;
}): Promise<{
  entries: TimeEntry[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}> {
  const offset = (page - 1) * limit;
  const whereConditions = [eq(timeEntries.userId, userId)];
  if (boardId) {
    whereConditions.push(eq(timeEntries.boardId, boardId));
  }

  const [entries, total] = await Promise.all([
    db.query.timeEntries.findMany({
      where: and(...whereConditions),
      with: {
        item: true,
      },
      orderBy: desc(timeEntries.startTime),
      limit,
      offset,
    }),
    db
      .select({ count: sql<number>`count(*)` })
      .from(timeEntries)
      .where(and(...whereConditions))
      .then((result) => result[0].count),
  ]);

  return {
    entries,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getTimeEntriesByTimeRange({
  userId,
  startTimestamp,
  endTimestamp,
  isFocusMode,
}: {
  userId: string;
  startTimestamp: number;
  endTimestamp: number;
  isFocusMode?: boolean;
}): Promise<TimeEntryWithRelations[]> {
  const startOfDay = new Date(startTimestamp);
  startOfDay.setHours(0, 0, 0, 0);

  const endOfDay = new Date(endTimestamp);
  endOfDay.setHours(23, 59, 59, 999);
  const whereConditions = [
    eq(timeEntries.userId, userId),
    gte(timeEntries.startTime, startOfDay.getTime()),
    lte(timeEntries.startTime, endOfDay.getTime()),
  ];

  // Add focus mode filter if specified
  if (isFocusMode !== undefined) {
    whereConditions.push(eq(timeEntries.isFocusMode, isFocusMode));
  }

  const entries = await db.query.timeEntries.findMany({
    where: and(...whereConditions),
    with: {
      item: true,
    },
    orderBy: desc(timeEntries.startTime),
  });

  return entries;
}

export async function getActivitiesForTimeEntry({ timeEntryId }: { timeEntryId: string }) {
  return await db.query.activities.findMany({
    where: eq(activities.timeEntryId, timeEntryId),
    orderBy: [desc(activities.timestamp), desc(activities.duration)],
  });
}

export type ClassificationStatus = "unclassified" | "partial" | "complete";

export type SessionProductivityMetrics = {
  classificationStatus: ClassificationStatus;
  totalActivities: number;
  classifiedActivities: number;
  productiveTime: number;
  sessionDuration: number;
  productivityPercentage: number;
};

export function calculateSessionProductivityMetrics(
  activityList: (typeof activities.$inferSelect)[]
): SessionProductivityMetrics {
  // Calculate classification status
  const totalActivities = activityList.length;
  const classifiedActivities = activityList.filter(
    (a: typeof activities.$inferSelect) => a.rating !== null
  ).length;

  let classificationStatus: ClassificationStatus = "unclassified";
  if (classifiedActivities === totalActivities && totalActivities > 0) {
    classificationStatus = "complete";
  } else if (classifiedActivities > 0) {
    classificationStatus = "partial";
  }

  // Calculate productivity for this session
  const productiveTime = activityList
    .filter((activity: typeof activities.$inferSelect) => activity.rating === 1)
    .reduce(
      (total: number, activity: typeof activities.$inferSelect) => total + activity.duration,
      0
    );
  const sessionDuration = activityList.reduce(
    (total: number, activity: typeof activities.$inferSelect) => total + activity.duration,
    0
  );
  const productivityPercentage =
    sessionDuration > 0 ? Math.min(100, Math.round((productiveTime / sessionDuration) * 100)) : 0;

  return {
    classificationStatus,
    totalActivities,
    classifiedActivities,
    productiveTime,
    sessionDuration,
    productivityPercentage,
  };
}

export async function getTimeEntriesForExport({
  userId,
  startDate,
  endDate,
}: {
  userId: string;
  startDate?: Date;
  endDate?: Date;
}): Promise<any[]> {
  const whereConditions = [eq(timeEntries.userId, userId)];

  // Add date filters if provided
  if (startDate) {
    whereConditions.push(gte(timeEntries.startTime, startDate.getTime()));
  }
  if (endDate) {
    const endOfDay = new Date(endDate);
    endOfDay.setHours(23, 59, 59, 999);
    whereConditions.push(lte(timeEntries.startTime, endOfDay.getTime()));
  }

  const entries = await db
    .select({
      id: timeEntries.id,
      startTime: timeEntries.startTime,
      endTime: timeEntries.endTime,
      duration: timeEntries.duration,
      description: timeEntries.description,
      isFocusMode: timeEntries.isFocusMode,
      boardId: timeEntries.boardId,
      itemId: timeEntries.itemId,
      boardName: boards.name,
      boardColor: boards.color,
      itemTitle: items.title,
      itemContent: items.content,
    })
    .from(timeEntries)
    .leftJoin(boards, eq(timeEntries.boardId, boards.id))
    .leftJoin(items, eq(timeEntries.itemId, items.id))
    .where(and(...whereConditions))
    .orderBy(desc(timeEntries.startTime));

  // Get activities with categories for each time entry
  const entriesWithActivities = await Promise.all(
    entries.map(async (entry) => {
      const activitiesData = await db
        .select({
          categoryName: categories.name,
          activityTitle: activities.title,
          activityDuration: activities.duration,
          rating: activities.rating,
        })
        .from(activities)
        .leftJoin(categories, eq(activities.categoryId, categories.id))
        .where(eq(activities.timeEntryId, entry.id));

      // Get unique categories used during this time entry
      const categoriesUsed = Array.from(
        new Set(activitiesData.map((a) => a.categoryName).filter(Boolean))
      ).join("; ");

      // Calculate productivity stats
      const totalActivityTime = activitiesData.reduce(
        (sum, a) => sum + (a.activityDuration || 0),
        0
      );
      const productiveTime = activitiesData
        .filter((a) => a.rating === 1)
        .reduce((sum, a) => sum + (a.activityDuration || 0), 0);
      const productivityPercentage =
        totalActivityTime > 0 ? Math.round((productiveTime / totalActivityTime) * 100) : 0;

      return {
        ...entry,
        categoriesUsed,
        productivityPercentage,
      };
    })
  );

  return entriesWithActivities;
}
