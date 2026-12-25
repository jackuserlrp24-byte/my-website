create table if not exists dev_todos (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null check (category in ('script','fix')),
  priority text not null check (priority in ('high','medium','low')),
  details text,
  added_by text,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create table if not exists dev_todo_board (id int primary key, message_id text not null);
alter table dev_todos enable row level security;
alter table dev_todo_board enable row level security;
