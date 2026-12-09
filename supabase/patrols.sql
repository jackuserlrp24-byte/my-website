-- Patrols + reminder setup. Safe to run more than once. Run the whole thing in the Supabase SQL editor.

create table if not exists patrols (
  id                 text primary key,
  discord_message_id text,
  title              text,
  division           text,
  date               text,
  time               text,
  lead               text,
  description        text,
  status             text not null default 'UPCOMING',
  image_url          text,
  attending          text[] not null default '{}',
  unattending        text[] not null default '{}',
  created_at         timestamptz not null default timezone('utc'::text, now()),
  reminded_at        timestamptz
);

-- If the table already existed, add anything it was missing
alter table patrols add column if not exists discord_message_id text;
alter table patrols add column if not exists title              text;
alter table patrols add column if not exists division           text;
alter table patrols add column if not exists date               text;
alter table patrols add column if not exists time               text;
alter table patrols add column if not exists lead               text;
alter table patrols add column if not exists description        text;
alter table patrols add column if not exists status             text default 'UPCOMING';
alter table patrols add column if not exists image_url          text;
alter table patrols add column if not exists attending          text[] not null default '{}';
alter table patrols add column if not exists unattending        text[] not null default '{}';
alter table patrols add column if not exists created_at         timestamptz not null default timezone('utc'::text, now());

-- The 5 minute reminder: marks a patrol as already pinged so it only happens once
alter table patrols add column if not exists reminded_at timestamptz;

-- The reminder skips patrols with no status, so make sure none are empty
update patrols set status = 'UPCOMING' where status is null;

-- Old patrols that were never reminded: mark them done so nothing stale ever pings
update patrols set reminded_at = now() where reminded_at is null and created_at < now() - interval '1 day';

-- Book On / Not Attending buttons look the patrol up by Discord message id
create index if not exists patrols_discord_message_id_idx on patrols (discord_message_id);
-- Reminder looks for patrols not yet reminded
create index if not exists patrols_reminder_idx on patrols (created_at desc) where reminded_at is null;

-- Remembers the reminder message so it is deleted with the patrol / when a new patrol is posted
alter table patrols add column if not exists reminder_message_id text;
