/**
 * Shared frequency utilities used by HabitsService and NotificationSchedulerService.
 *
 * All date operations use UTC to stay consistent with the scheduler's minute counter.
 */

export enum TaskFrequency {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
  YEARLY = 'YEARLY',
  /** Done a single time: shown on one day at a time until it is completed. */
  ONCE = 'ONCE',
}

/**
 * Given a habit's creation date and a target date (both UTC-normalized),
 * returns the canonical entry date for that frequency period: the day the
 * period containing targetDate starts.
 *
 * Periods start on the habit's day and last until the day before the next one,
 * so a weekly habit started on a Tuesday runs from Tuesday to Monday.
 *
 * - DAILY   → the target date itself
 * - ONCE    → the target date itself (the day it is being completed on)
 * - WEEKLY  → the latest weekday of createdAt on or before targetDate
 * - MONTHLY → the latest day-of-month of createdAt on or before targetDate
 * - YEARLY  → the latest day+month of createdAt on or before targetDate
 */
export function getSearchDateForFrequency(
  frequency: string,
  habitCreatedAt: Date,
  targetDate: Date,
): Date {
  switch (frequency) {
    case TaskFrequency.WEEKLY:
      return getWeekPeriodStart(habitCreatedAt, targetDate);
    case TaskFrequency.MONTHLY:
      return getMonthPeriodStart(habitCreatedAt, targetDate);
    case TaskFrequency.YEARLY:
      return getYearPeriodStart(habitCreatedAt, targetDate);
    case TaskFrequency.DAILY:
    default:
      return normalizeDate(targetDate);
  }
}

/**
 * Returns true only when targetDate is the day this habit is due,
 * given its frequency and creation date. A habit is never due before the
 * day it starts.
 *
 * A ONCE habit is due every day from its start day until it is completed; the
 * caller checks its completion (see pickOnceEntry and getOnceDisplayDay).
 */
export function isHabitDueOnDate(
  frequency: string,
  habitCreatedAt: Date,
  targetDate: Date,
): boolean {
  if (normalizeDate(targetDate) < normalizeDate(habitCreatedAt)) {
    return false;
  }

  const searchDate = getSearchDateForFrequency(
    frequency,
    habitCreatedAt,
    targetDate,
  );
  return searchDate.getTime() === normalizeDate(targetDate).getTime();
}

/**
 * Frequencies whose task is shown every day of its period until it is
 * completed, and shown as missed on the days of a period that ended undone.
 */
export function spansPeriod(frequency: string): boolean {
  return (
    frequency === TaskFrequency.WEEKLY ||
    frequency === TaskFrequency.MONTHLY ||
    frequency === TaskFrequency.YEARLY
  );
}

/**
 * Last day of the period that starts on `periodStart` (see
 * getSearchDateForFrequency): the day before the next period starts.
 */
export function getPeriodEnd(
  frequency: string,
  habitCreatedAt: Date,
  periodStart: Date,
): Date {
  const start = normalizeDate(periodStart);
  let next: Date;
  switch (frequency) {
    case TaskFrequency.WEEKLY:
      next = new Date(start);
      next.setUTCDate(next.getUTCDate() + 7);
      break;
    case TaskFrequency.MONTHLY:
      next = utcDateClamped(
        start.getUTCFullYear(),
        start.getUTCMonth() + 1,
        habitCreatedAt.getUTCDate(),
      );
      break;
    case TaskFrequency.YEARLY:
      next = utcDateClamped(
        start.getUTCFullYear() + 1,
        habitCreatedAt.getUTCMonth(),
        habitCreatedAt.getUTCDate(),
      );
      break;
    default:
      return start;
  }
  next.setUTCDate(next.getUTCDate() - 1);
  return next;
}

/**
 * How a habit that spans a period (see spansPeriod) looks on `targetDate`:
 * hidden before it starts and after the day it was completed, missed when its
 * period ended before `today` without being completed, otherwise shown.
 *
 * `entry` is the one of the period containing targetDate. Entries completed
 * before completedOn was stored count as completed on their period's first day.
 */
export function getPeriodVisibility(
  frequency: string,
  habitCreatedAt: Date,
  targetDate: Date,
  today: Date,
  entry?: { date: Date; completed: boolean; completedOn?: Date | null },
): 'hidden' | 'shown' | 'missed' {
  const target = normalizeDate(targetDate);
  if (target < normalizeDate(habitCreatedAt)) return 'hidden';

  if (entry?.completed) {
    const completedOn = normalizeDate(entry.completedOn ?? entry.date);
    return target > completedOn ? 'hidden' : 'shown';
  }

  const periodStart = getSearchDateForFrequency(
    frequency,
    habitCreatedAt,
    target,
  );
  const periodEnd = getPeriodEnd(frequency, habitCreatedAt, periodStart);
  return periodEnd < normalizeDate(today) ? 'missed' : 'shown';
}

/**
 * The entry that holds the state of a ONCE habit, out of its entries dated on
 * or after its start day: the completed one if there is any (the earliest),
 * otherwise the latest, which carries the subtask progress.
 */
export function pickOnceEntry<T extends { date: Date; completed: boolean }>(
  entries: T[],
): T | undefined {
  const sorted = [...entries].sort(
    (a, b) => a.date.getTime() - b.date.getTime(),
  );
  return sorted.find((e) => e.completed) ?? sorted[sorted.length - 1];
}

/**
 * The only day a ONCE habit is shown on: the day it was completed, or while it
 * is pending, the user's current day (its start day if that is still to come),
 * so a habit left undone moves to the next day.
 */
export function getOnceDisplayDay(
  habitCreatedAt: Date,
  today: Date,
  entry?: { date: Date; completed: boolean },
): Date {
  if (entry?.completed) return normalizeDate(entry.date);
  const start = normalizeDate(habitCreatedAt);
  const current = normalizeDate(today);
  return start > current ? start : current;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

export function normalizeDate(date: Date): Date {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/**
 * Local calendar day for a UTC offset, as UTC midnight (the way habit start
 * dates and entry dates are stored).
 */
export function localDayStart(now: Date, utcOffsetMinutes: number): Date {
  return normalizeDate(new Date(now.getTime() + utcOffsetMinutes * 60_000));
}

function daysInMonthUTC(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/**
 * Builds a UTC midnight date, clamping the day to the last day of the month so
 * that e.g. a habit created on the 31st is due on April 30th instead of
 * overflowing into May.
 */
function utcDateClamped(year: number, month: number, day: number): Date {
  return new Date(
    Date.UTC(year, month, Math.min(day, daysInMonthUTC(year, month))),
  );
}

/** The latest weekday of `habitCreatedAt` on or before `targetDate`. */
function getWeekPeriodStart(habitCreatedAt: Date, targetDate: Date): Date {
  const daysBack =
    (targetDate.getUTCDay() - habitCreatedAt.getUTCDay() + 7) % 7;
  const result = normalizeDate(targetDate);
  result.setUTCDate(result.getUTCDate() - daysBack);
  return result;
}

/**
 * The latest day-of-month of `habitCreatedAt` on or before `targetDate`
 * (clamped to the last day of shorter months).
 */
function getMonthPeriodStart(habitCreatedAt: Date, targetDate: Date): Date {
  const target = normalizeDate(targetDate);
  const day = habitCreatedAt.getUTCDate();
  const inMonth = utcDateClamped(
    target.getUTCFullYear(),
    target.getUTCMonth(),
    day,
  );
  return inMonth <= target
    ? inMonth
    : utcDateClamped(target.getUTCFullYear(), target.getUTCMonth() - 1, day);
}

/**
 * The latest day+month of `habitCreatedAt` on or before `targetDate`
 * (Feb 29 falls on Feb 28 of non-leap years).
 */
function getYearPeriodStart(habitCreatedAt: Date, targetDate: Date): Date {
  const target = normalizeDate(targetDate);
  const month = habitCreatedAt.getUTCMonth();
  const day = habitCreatedAt.getUTCDate();
  const inYear = utcDateClamped(target.getUTCFullYear(), month, day);
  return inYear <= target
    ? inYear
    : utcDateClamped(target.getUTCFullYear() - 1, month, day);
}
