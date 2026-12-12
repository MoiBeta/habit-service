import { describe, expect, it } from '@jest/globals';
import {
  TaskFrequency,
  getOnceDisplayDay,
  getPeriodEnd,
  getPeriodVisibility,
  getSearchDateForFrequency,
  isHabitDueOnDate,
  localDayStart,
  pickOnceEntry,
} from './frequency.utils';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('frequency utils', () => {
  it('MONTHLY habit created on the 31st is due on the last day of shorter months', () => {
    const createdAt = d('2026-01-31');
    expect(isHabitDueOnDate(TaskFrequency.MONTHLY, createdAt, d('2026-04-30'))).toBe(true);
    expect(isHabitDueOnDate(TaskFrequency.MONTHLY, createdAt, d('2026-02-28'))).toBe(true);
    expect(isHabitDueOnDate(TaskFrequency.MONTHLY, createdAt, d('2026-05-01'))).toBe(false);
    expect(isHabitDueOnDate(TaskFrequency.MONTHLY, createdAt, d('2026-05-31'))).toBe(true);
  });

  it('YEARLY habit created on Feb 29 is due on Feb 28 of non-leap years', () => {
    const createdAt = d('2028-02-29');
    expect(isHabitDueOnDate(TaskFrequency.YEARLY, createdAt, d('2029-02-28'))).toBe(true);
    expect(isHabitDueOnDate(TaskFrequency.YEARLY, createdAt, d('2029-03-01'))).toBe(false);
  });

  it('YEARLY search date does not overflow when the target day is past the created month length', () => {
    const createdAt = d('2026-02-10');
    expect(
      getSearchDateForFrequency(TaskFrequency.YEARLY, createdAt, d('2027-01-31')).toISOString(),
    ).toBe(d('2027-02-10').toISOString());
  });

  it('WEEKLY periods are calendar weeks from Sunday to Saturday', () => {
    const createdAt = d('2026-12-05'); // Saturday
    // Monday Dec 7 belongs to the week Dec 6-12, not to the one of Dec 5.
    expect(
      getSearchDateForFrequency(TaskFrequency.WEEKLY, createdAt, d('2026-12-07')).toISOString(),
    ).toBe(d('2026-12-12').toISOString());
    expect(getPeriodEnd(TaskFrequency.WEEKLY, d('2026-12-07')).toISOString()).toBe(
      d('2026-12-12').toISOString(),
    );
    expect(getPeriodEnd(TaskFrequency.WEEKLY, d('2026-12-05')).toISOString()).toBe(
      d('2026-12-05').toISOString(),
    );
  });

  it('MONTHLY and YEARLY periods are calendar months and years', () => {
    expect(getPeriodEnd(TaskFrequency.MONTHLY, d('2026-02-10')).toISOString()).toBe(
      d('2026-02-28').toISOString(),
    );
    expect(getPeriodEnd(TaskFrequency.YEARLY, d('2026-02-10')).toISOString()).toBe(
      d('2026-12-31').toISOString(),
    );
  });

  describe('getPeriodVisibility', () => {
    const createdAt = d('2026-12-01'); // Tuesday
    const today = d('2026-12-11'); // Friday, week Dec 6 - Dec 12

    it('shows a pending weekly habit from its weekday to the end of the week', () => {
      for (const day of ['2026-12-08', '2026-12-11', '2026-12-12']) {
        expect(getPeriodVisibility(TaskFrequency.WEEKLY, createdAt, d(day), today)).toBe('shown');
      }
      for (const day of ['2026-12-06', '2026-12-07']) {
        expect(getPeriodVisibility(TaskFrequency.WEEKLY, createdAt, d(day), today)).toBe('hidden');
      }
    });

    it('shows a pending monthly habit only from its day of the month', () => {
      const monthly = d('2026-11-20');
      expect(getPeriodVisibility(TaskFrequency.MONTHLY, monthly, d('2026-12-12'), today)).toBe('hidden');
      expect(getPeriodVisibility(TaskFrequency.MONTHLY, monthly, d('2026-12-20'), today)).toBe('shown');
      expect(getPeriodVisibility(TaskFrequency.MONTHLY, monthly, d('2026-12-31'), today)).toBe('shown');
    });

    it('shows a pending yearly habit only from its day of the year', () => {
      const yearly = d('2025-12-20');
      expect(getPeriodVisibility(TaskFrequency.YEARLY, yearly, d('2026-12-12'), today)).toBe('hidden');
      expect(getPeriodVisibility(TaskFrequency.YEARLY, yearly, d('2026-12-20'), today)).toBe('shown');
    });

    it('hides it after the day it was completed', () => {
      const entry = { date: d('2026-12-08'), completed: true, completedOn: d('2026-12-10') };
      expect(getPeriodVisibility(TaskFrequency.WEEKLY, createdAt, d('2026-12-09'), today, entry)).toBe('shown');
      expect(getPeriodVisibility(TaskFrequency.WEEKLY, createdAt, d('2026-12-10'), today, entry)).toBe('shown');
      expect(getPeriodVisibility(TaskFrequency.WEEKLY, createdAt, d('2026-12-11'), today, entry)).toBe('hidden');
    });

    it('shows an entry completed without completedOn only on its own date', () => {
      const entry = { date: d('2026-12-08'), completed: true, completedOn: null };
      expect(getPeriodVisibility(TaskFrequency.WEEKLY, createdAt, d('2026-12-07'), today, entry)).toBe('hidden');
      expect(getPeriodVisibility(TaskFrequency.WEEKLY, createdAt, d('2026-12-08'), today, entry)).toBe('shown');
      expect(getPeriodVisibility(TaskFrequency.WEEKLY, createdAt, d('2026-12-09'), today, entry)).toBe('hidden');
    });

    it('marks the days of a past week left undone as missed', () => {
      expect(getPeriodVisibility(TaskFrequency.WEEKLY, createdAt, d('2026-12-05'), today)).toBe('missed');
      expect(getPeriodVisibility(TaskFrequency.WEEKLY, createdAt, d('2026-12-01'), today)).toBe('missed');
    });

    it('hides it before the habit starts', () => {
      expect(getPeriodVisibility(TaskFrequency.WEEKLY, createdAt, d('2026-11-30'), today)).toBe('hidden');
    });
  });

  it('WEEKLY habit is due only on its weekday', () => {
    const createdAt = d('2026-10-27'); // Tuesday
    expect(isHabitDueOnDate(TaskFrequency.WEEKLY, createdAt, d('2026-11-03'))).toBe(true);
    expect(isHabitDueOnDate(TaskFrequency.WEEKLY, createdAt, d('2026-11-04'))).toBe(false);
  });

  it('a habit is not due before its start day', () => {
    const startsAt = d('2026-11-05');
    expect(isHabitDueOnDate(TaskFrequency.DAILY, startsAt, d('2026-11-04'))).toBe(false);
    expect(isHabitDueOnDate(TaskFrequency.DAILY, startsAt, d('2026-11-05'))).toBe(true);
    expect(isHabitDueOnDate(TaskFrequency.WEEKLY, startsAt, d('2026-10-29'))).toBe(false);
    expect(isHabitDueOnDate(TaskFrequency.WEEKLY, startsAt, d('2026-11-12'))).toBe(true);
  });

  it('localDayStart returns the local calendar day for the offset', () => {
    // Tuesday 21:00 in UTC-5 is already Wednesday in UTC.
    const now = new Date('2026-10-28T02:00:00.000Z');
    expect(localDayStart(now, -300).toISOString()).toBe(d('2026-10-27').toISOString());
    expect(localDayStart(now, 0).toISOString()).toBe(d('2026-10-28').toISOString());
  });

  describe('ONCE', () => {
    const start = d('2026-11-10');
    const entry = (iso: string, completed: boolean) => ({ date: d(iso), completed });

    it('a pending habit is shown on the current day only', () => {
      expect(getOnceDisplayDay(start, d('2026-11-10'))).toEqual(d('2026-11-10'));
      // Not completed on the 10th or 11th: it moved to the 12th.
      expect(getOnceDisplayDay(start, d('2026-11-12'))).toEqual(d('2026-11-12'));
      expect(
        getOnceDisplayDay(start, d('2026-11-12'), entry('2026-11-10', false)),
      ).toEqual(d('2026-11-12'));
    });

    it('a pending habit that has not started is shown on its start day', () => {
      expect(getOnceDisplayDay(start, d('2026-11-08'))).toEqual(start);
    });

    it('a completed habit stays on the day it was completed', () => {
      const done = entry('2026-11-11', true);
      expect(getOnceDisplayDay(start, d('2026-11-11'), done)).toEqual(d('2026-11-11'));
      expect(getOnceDisplayDay(start, d('2026-11-20'), done)).toEqual(d('2026-11-11'));
    });

    it('picks the completed entry, or the latest one while pending', () => {
      expect(pickOnceEntry([])).toBeUndefined();
      expect(
        pickOnceEntry([entry('2026-11-12', false), entry('2026-11-10', false)])?.date,
      ).toEqual(d('2026-11-12'));
      expect(
        pickOnceEntry([entry('2026-11-12', false), entry('2026-11-11', true)])?.date,
      ).toEqual(d('2026-11-11'));
    });
  });
});
