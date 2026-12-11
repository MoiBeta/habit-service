-- Local day an entry was completed on. Weekly, monthly and yearly habits are
-- shown every day of their period until then, and not after.
ALTER TABLE "HabitEntry" ADD COLUMN "completedOn" TIMESTAMP(3);
