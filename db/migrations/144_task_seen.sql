-- Tasks a person has clicked on the Tasks list. Until they do, the task shows as new (a dot, bold), like an unread
-- email. Per person, so it follows them to any browser; read with the list in one indexed lookup.
create table if not exists task_seen (
  user_id    uuid not null references app_user(id) on delete cascade,
  matter_id  uuid not null,
  ref        text not null,             -- as task_dismissal: decision:<eventId> | step:<key> | issue:<id> | ...
  tenant_id  uuid not null references tenant(id),
  seen_at    timestamptz not null default now(),
  primary key (user_id, matter_id, ref)
);

alter table task_seen enable row level security;
drop policy if exists task_seen_all on task_seen;
create policy task_seen_all on task_seen for all to public using (true) with check (true);

comment on table task_seen is 'Tasks a person has clicked on the Tasks list; the rest show as new.';
