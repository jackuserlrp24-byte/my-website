-- Run once in the Supabase SQL editor (after training-departments.sql).
-- Lets the portal set the training room's voice status to the training title when the instructor joins.
alter table trainings add column if not exists room_status_set boolean not null default false;
