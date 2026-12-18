-- ASSUMES an existing `channels` table. Adds audit columns used by the edit action; safe to re-run.
alter table channels add column if not exists updated_at timestamptz not null default now();
alter table channels add column if not exists updated_by text;
