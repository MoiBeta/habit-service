import { describe, expect, it, jest } from '@jest/globals';
import { HabitsService } from './habits.service';

describe('HabitsService', () => {
  it('maps subtasks with a sourceSubTaskId fallback when the source is missing', () => {
    const service = new HabitsService({} as any, {} as any);

    const response = (service as any).mapHabitToResponse(
      {
        id: 'habit-1',
        userId: 'user-1',
        name: 'Test habit',
        description: null,
        frequency: 'DAILY',
        priority: 100,
        subTasks: [{ id: 'sub-1', title: 'Subtask', completed: false }],
      },
      {
        id: 'entry-1',
        date: new Date('2026-01-01T00:00:00.000Z'),
        completed: false,
        completedAt: null,
        subTasks: [{ id: 'entry-sub-1', title: 'Subtask', completed: false }],
      },
    );

    expect(response.subtasks[0].sourceSubTaskId).toBe('entry-sub-1');
  });

  it('returns only the active reminder', () => {
    const service = new HabitsService({} as any, {} as any);
    const habit = {
      id: 'habit-1',
      userId: 'user-1',
      name: 'Test habit',
      frequency: 'DAILY',
      priority: 100,
      subTasks: [],
    };

    const withReminder = (service as any).mapHabitToResponse({
      ...habit,
      reminders: [{ timeMinutes: 1215, utcOffsetMinutes: -300, enabled: true }],
    });
    expect(withReminder.reminder).toEqual({
      timeMinutes: 1215,
      utcOffsetMinutes: -300,
    });

    const disabled = (service as any).mapHabitToResponse({
      ...habit,
      reminders: [{ timeMinutes: 1215, utcOffsetMinutes: -300, enabled: false }],
    });
    expect(disabled.reminder).toBeNull();
  });

  describe('ONCE habits', () => {
    const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
    const habit = {
      id: 'once-1',
      userId: 'user-1',
      name: 'Renovar pasaporte',
      frequency: 'ONCE',
      priority: 100,
      createdAt: day('2026-11-10'),
      subTasks: [],
      reminders: [],
    };

    function setup(entries: any[], habitOverrides: Record<string, unknown> = {}) {
      const stored = { ...habit, ...habitOverrides };
      const prisma = {
        habit: {
          findMany: jest.fn().mockResolvedValue([stored] as never),
          findFirst: jest.fn().mockResolvedValue(stored as never),
          findUnique: jest.fn().mockResolvedValue(stored as never),
          update: jest.fn(),
        },
        habitEntry: {
          findMany: jest.fn().mockResolvedValue(entries as never),
          findUnique: jest.fn(),
          update: jest.fn((args: any) =>
            Promise.resolve({ ...entries[0], ...args.data, subTasks: [] }),
          ),
          upsert: jest.fn((args: any) =>
            Promise.resolve({ id: 'new', ...args.create, subTasks: [] }),
          ),
          deleteMany: jest.fn(),
        },
      };
      return { prisma, service: new HabitsService(prisma as any, {} as any) };
    }

    const idsOn = async (service: HabitsService, date: string, today: string) =>
      (await service.getHabits('user-1', day(date), day(today))).map((h) => h.id);

    it('a pending task is shown only on the current day', async () => {
      const { service } = setup([
        { id: 'e1', habitId: 'once-1', date: day('2026-11-10'), completed: false, subTasks: [] },
      ]);

      expect(await idsOn(service, '2026-11-12', '2026-11-12')).toEqual(['once-1']);
      // Not on the days it was left undone, nor on the days to come.
      expect(await idsOn(service, '2026-11-10', '2026-11-12')).toEqual([]);
      expect(await idsOn(service, '2026-11-11', '2026-11-12')).toEqual([]);
      expect(await idsOn(service, '2026-11-13', '2026-11-12')).toEqual([]);
    });

    it('a pending task is returned with the day it is shown on', async () => {
      const { service } = setup([
        { id: 'e1', habitId: 'once-1', date: day('2026-11-10'), completed: false, subTasks: [] },
      ]);

      const [task] = await service.getHabits('user-1', day('2026-11-12'), day('2026-11-12'));
      expect(task.startDate).toEqual(day('2026-11-12'));
      expect(task.completed).toBe(false);
    });

    it('a completed task is shown only on the day it was completed', async () => {
      const { service } = setup([
        { id: 'e1', habitId: 'once-1', date: day('2026-11-11'), completed: true, subTasks: [] },
      ]);

      expect(await idsOn(service, '2026-11-11', '2026-11-12')).toEqual(['once-1']);
      expect(await idsOn(service, '2026-11-12', '2026-11-12')).toEqual([]);
      expect(await idsOn(service, '2026-11-13', '2026-11-14')).toEqual([]);
    });

    it('a task that starts on a later day is shown on that day', async () => {
      const { service } = setup([]);

      expect(await idsOn(service, '2026-11-10', '2026-11-08')).toEqual(['once-1']);
      expect(await idsOn(service, '2026-11-08', '2026-11-08')).toEqual([]);
    });

    it('completing it moves its entry to the day it was completed on', async () => {
      const { service, prisma } = setup([
        { id: 'e1', habitId: 'once-1', date: day('2026-11-10'), completed: false, subTasks: [] },
      ]);

      const result = await service.toggleHabit('user-1', 'once-1', day('2026-11-12'));

      expect(prisma.habitEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'e1' },
          data: expect.objectContaining({ completed: true, date: day('2026-11-12') }),
        }),
      );
      expect(result.completed).toBe(true);
      expect(result.startDate).toEqual(day('2026-11-12'));
    });

    it('undoing the completion leaves it pending again', async () => {
      const { service, prisma } = setup([
        { id: 'e1', habitId: 'once-1', date: day('2026-11-11'), completed: true, subTasks: [] },
      ]);

      await service.toggleHabit('user-1', 'once-1', day('2026-11-11'));

      const data = (prisma.habitEntry.update.mock.calls[0][0] as any).data;
      expect(data).toEqual({ completed: false, completedAt: null, completedOn: null });
    });

    it('completing a task without an entry creates it on that day', async () => {
      const { service, prisma } = setup([]);

      await service.toggleHabit('user-1', 'once-1', day('2026-11-12'));

      expect((prisma.habitEntry.upsert.mock.calls[0][0] as any).create).toEqual(
        expect.objectContaining({ date: day('2026-11-12'), completed: true }),
      );
    });
  });

  describe('WEEKLY habits shown until completed', () => {
    const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
    // Starts on Tuesday Dec 1: the entry of each week (Sunday to Saturday) is
    // dated on its Tuesday.
    const weeklyHabit = {
      id: 'weekly-1',
      userId: 'user-1',
      name: 'Lavar el carro',
      frequency: 'WEEKLY',
      showUntilCompleted: true,
      priority: 100,
      createdAt: day('2026-12-01'),
      subTasks: [],
      reminders: [],
    };

    function setup(entries: any[], overrides: Record<string, unknown> = {}) {
      const habit = { ...weeklyHabit, ...overrides };
      const prisma = {
        habit: {
          findMany: jest.fn().mockResolvedValue([habit] as never),
          findFirst: jest.fn().mockResolvedValue(habit as never),
          findUnique: jest.fn().mockResolvedValue(habit as never),
        },
        habitEntry: {
          findMany: jest.fn((args: any) =>
            Promise.resolve(
              entries.filter((e) =>
                args.where.OR.some(
                  (f: any) => f.date instanceof Date && f.date.getTime() === e.date.getTime(),
                ),
              ),
            ),
          ),
          findUnique: jest.fn((args: any) =>
            Promise.resolve(
              entries.find(
                (e) => e.date.getTime() === args.where.habitId_date.date.getTime(),
              ) ?? null,
            ),
          ),
          update: jest.fn((args: any) =>
            Promise.resolve({ ...entries[0], ...args.data, subTasks: [] }),
          ),
          upsert: jest.fn((args: any) =>
            Promise.resolve({ id: 'new', ...args.create, subTasks: [] }),
          ),
        },
      };
      return { prisma, service: new HabitsService(prisma as any, {} as any) };
    }

    it('a pending habit is shown every day of its week', async () => {
      const { service } = setup([]);
      for (const date of ['2026-12-06', '2026-12-11', '2026-12-12']) {
        const tasks = await service.getHabits('user-1', day(date), day('2026-12-11'));
        expect(tasks.map((t) => [t.id, t.expired])).toEqual([['weekly-1', false]]);
        expect(tasks[0].startDate).toEqual(day('2026-12-08'));
      }
    });

    it('is not shown after the day it was completed', async () => {
      const { service } = setup([
        {
          id: 'e1',
          habitId: 'weekly-1',
          date: day('2026-12-08'),
          completed: true,
          completedOn: day('2026-12-09'),
          subTasks: [],
        },
      ]);
      const ids = async (date: string) =>
        (await service.getHabits('user-1', day(date), day('2026-12-11'))).map((t) => t.id);

      expect(await ids('2026-12-09')).toEqual(['weekly-1']);
      expect(await ids('2026-12-11')).toEqual([]);
    });

    it('a past week left undone is shown as expired', async () => {
      const { service } = setup([]);
      const [task] = await service.getHabits('user-1', day('2026-12-05'), day('2026-12-11'));
      expect(task.expired).toBe(true);
      expect(task.completed).toBe(false);
      expect(task.startDate).toEqual(day('2026-12-01'));
    });

    it("what was done this week does not show on last week's days", async () => {
      const { service } = setup([
        {
          id: 'e1',
          habitId: 'weekly-1',
          date: day('2026-12-08'),
          completed: true,
          completedOn: day('2026-12-08'),
          subTasks: [],
        },
      ]);
      const [lastSaturday] = await service.getHabits('user-1', day('2026-12-05'), day('2026-12-11'));
      expect(lastSaturday.completed).toBe(false);
      expect(lastSaturday.expired).toBe(true);
    });

    it('an expired week can no longer be completed', async () => {
      const { service, prisma } = setup([]);
      await expect(
        service.toggleHabit('user-1', 'weekly-1', day('2026-12-05'), day('2026-12-11')),
      ).rejects.toThrow('period has ended');
      expect(prisma.habitEntry.upsert).not.toHaveBeenCalled();
    });

    it('completing it stores the day it was completed on', async () => {
      const { service, prisma } = setup([]);
      await service.toggleHabit('user-1', 'weekly-1', day('2026-12-10'), day('2026-12-11'));
      expect((prisma.habitEntry.upsert.mock.calls[0][0] as any).create).toEqual(
        expect.objectContaining({ date: day('2026-12-08'), completedOn: day('2026-12-10') }),
      );
    });

    describe('shown only on their weekday (routines)', () => {
      const routine = { showUntilCompleted: false };

      it('is shown only on its weekday, and only that day is due', async () => {
        const { service } = setup([], routine);
        const ids = async (date: string) =>
          (await service.getHabits('user-1', day(date), day('2026-12-11'))).map((t) => t.id);

        expect(await ids('2026-12-08')).toEqual(['weekly-1']);
        expect(await ids('2026-12-07')).toEqual([]);
        expect(await ids('2026-12-11')).toEqual([]);
        expect(await ids('2026-12-12')).toEqual([]);
      });

      it('a past weekday left undone is not shown as expired', async () => {
        const { service } = setup([], routine);
        const [task] = await service.getHabits('user-1', day('2026-12-01'), day('2026-12-11'));
        expect(task.expired).toBe(false);
        expect(task.showUntilCompleted).toBe(false);
      });

      it('can still be completed on a past weekday', async () => {
        const { service, prisma } = setup([], routine);
        await service.toggleHabit('user-1', 'weekly-1', day('2026-12-01'), day('2026-12-11'));
        expect(prisma.habitEntry.upsert).toHaveBeenCalled();
      });
    });
  });
});
