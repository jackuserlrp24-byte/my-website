-- Run once in the Supabase SQL editor.

create table if not exists anticheat_detections (
  id uuid primary key default gen_random_uuid(),
  discord_id text not null,
  username text,
  license text,
  type text not null,
  label text,
  severity text not null default 'strike',
  detail text,
  action_taken text,
  created_at timestamptz not null default now()
);
create index if not exists anticheat_detections_discord_idx on anticheat_detections (discord_id, created_at desc);

create table if not exists ban_appeal_messages (
  id uuid primary key default gen_random_uuid(),
  appeal_id uuid not null references ban_appeals(id) on delete cascade,
  sender_name text not null,
  sender_role text,
  body text not null,
  dm_sent boolean default false,
  created_at timestamptz not null default now()
);
create index if not exists ban_appeal_messages_appeal_idx on ban_appeal_messages (appeal_id, created_at);

alter table ban_appeals add column if not exists final_decision boolean default false;

alter table anticheat_detections enable row level security;
alter table ban_appeal_messages enable row level security;
