-- Run once in the Supabase SQL editor. Safe to re-run.
-- Fixes "Could not save the training": makes sure every column the Post Training form writes exists,
-- allows the CIV department, and tells Supabase's API to reload its schema.

alter table trainings add column if not exists division_id text;
alter table trainings add column if not exists department text not null default 'MET';
alter table trainings add column if not exists required_role_ids text[] not null default '{}';
alter table trainings add column if not exists vc_label text;
alter table trainings add column if not exists room_renamed boolean not null default false;
alter table trainings add column if not exists room_original_name text;
alter table trainings add column if not exists room_status_set boolean not null default false;
alter table trainings add column if not exists template_key text;
alter table trainings add column if not exists host_id text;
alter table trainings add column if not exists room_id text;
alter table trainings add column if not exists requires_ipp boolean not null default false;
alter table trainings add column if not exists image_url text;

-- Drop any old check constraint that only allows MET / LAS / LFB (CIV was added later).
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.trainings'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%department%'
  loop
    execute format('alter table trainings drop constraint %I', c.conname);
  end loop;
end $$;
alter table trainings add constraint trainings_department_check check (department in ('MET','LAS','LFB','CIV'));

-- Make Supabase's API pick up the new columns straight away.
notify pgrst, 'reload schema';
