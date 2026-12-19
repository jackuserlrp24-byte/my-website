-- LOA DM reminders. Safe to run more than once. Run in the Supabase SQL editor.
-- Remembers that the "your LOA ends today" DM has been sent, so each LOA only gets it once.
alter table loa_requests add column if not exists end_reminded_at timestamptz;
