-- Tracks whether the "training starts soon" DMs have gone out, so nobody is DMed twice.
-- Delay / reschedule clear it so the reminder is sent again for the new time.
alter table public.trainings add column if not exists reminder_sent_at timestamptz;
notify pgrst, 'reload schema';
