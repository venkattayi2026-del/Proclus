export interface ScheduleDueCheck {
  dayOfWeek: number; // 0=Sunday..6=Saturday, UTC (matches Date#getUTCDay)
  hourUtc: number;
  lastTriggeredAt: Date | null;
}

const SIX_DAYS_MS = 6 * 24 * 60 * 60 * 1000;

/**
 * Pure due-check used by the weekly-research cron route (kept separate from
 * the route so it's unit-testable without a DB or an HTTP request). A
 * schedule is due once per calendar week: today matches its configured
 * weekday, the current UTC hour has reached its configured hour, and it
 * hasn't already fired within the last 6 days (guards against double-firing
 * if the cron route is invoked more than once around the same time, e.g. a
 * platform retry).
 */
export function isScheduleDue(schedule: ScheduleDueCheck, now: Date): boolean {
  if (now.getUTCDay() !== schedule.dayOfWeek) return false;
  if (now.getUTCHours() < schedule.hourUtc) return false;
  if (!schedule.lastTriggeredAt) return true;
  return now.getTime() - schedule.lastTriggeredAt.getTime() >= SIX_DAYS_MS;
}
