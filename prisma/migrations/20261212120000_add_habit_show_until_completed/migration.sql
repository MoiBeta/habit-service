-- Weekly, monthly and yearly habits are shown only on the day they are due,
-- unless they ask to be shown every day of their period until completed.
ALTER TABLE "Habit" ADD COLUMN "showUntilCompleted" BOOLEAN NOT NULL DEFAULT false;
