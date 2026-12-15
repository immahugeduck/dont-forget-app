-- Independent @time reminders per journal line. Existing whole-note reminders
-- remain in reminder_at and continue to be delivered.
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS line_reminders JSONB NOT NULL DEFAULT '[]'::jsonb;
