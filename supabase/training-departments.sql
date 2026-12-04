-- Run once in the Supabase SQL editor.
-- Trainer panel sections (MET / LAS / LFB), per-training role requirements and the DND room name.
alter table trainings add column if not exists department text not null default 'MET';
alter table trainings add column if not exists required_role_ids text[] not null default '{}';
alter table trainings add column if not exists vc_label text;
alter table trainings add column if not exists room_renamed boolean not null default false;
alter table trainings add column if not exists room_original_name text;
