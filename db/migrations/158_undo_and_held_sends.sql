-- 158: what a person does can be undone (docs/spec/undo.md).
--   outbound_hold   every email and WhatsApp the engine sends waits two minutes here before it goes.
--   person_action   what a person did on a case: the events it appended and, through outbound_hold, the messages it queued.
-- An undo cancels the messages and appends action_undone to the log. The log itself stays append-only.
create table if not exists person_action (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  matter_id   uuid not null references matter(id) on delete cascade,
  user_id     uuid references app_user(id) on delete set null,
  title       text not null,
  event_ids   uuid[] not null default '{}',
  blocked     text,
  created_at  timestamptz not null default now(),
  done_at     timestamptz,
  undone_at   timestamptz,
  undone_by   uuid references app_user(id) on delete set null
);
create index if not exists person_action_recent_idx on person_action (tenant_id, created_at desc);
create index if not exists person_action_matter_idx on person_action (matter_id, created_at desc);

create table if not exists outbound_hold (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references tenant(id) on delete cascade,
  matter_id        uuid references matter(id) on delete cascade,
  action_id        uuid references person_action(id) on delete set null,
  kind             text not null check (kind in ('mailbox', 'email', 'whatsapp', 'whatsapp_nudge', 'whatsapp_reply')),
  from_user        uuid references app_user(id) on delete set null,
  recipients       text[] not null,
  subject          text,
  payload          jsonb not null default '{}'::jsonb,
  attachment_names jsonb not null default '[]'::jsonb,
  attachment_bytes bytea[] not null default '{}',
  status           text not null default 'held' check (status in ('held', 'sending', 'sent', 'cancelled', 'failed')),
  release_at       timestamptz not null,
  claimed_at       timestamptz,
  finished_at      timestamptz,
  provider_ref     text,
  error            text,
  created_at       timestamptz not null default now()
);
create index if not exists outbound_hold_due_idx on outbound_hold (release_at) where status in ('held', 'sending');
create index if not exists outbound_hold_action_idx on outbound_hold (action_id) where action_id is not null;

alter table person_action enable row level security;
drop policy if exists person_action_wall on person_action;
create policy person_action_wall on person_action for all to public
  using (tenant_id = (select tenant_id from app_user where id::text = current_setting('app.user_id', true)) or current_setting('app.user_id', true) is null or current_setting('app.user_id', true) = '')
  with check (tenant_id = (select tenant_id from app_user where id::text = current_setting('app.user_id', true)) or current_setting('app.user_id', true) is null or current_setting('app.user_id', true) = '');

alter table outbound_hold enable row level security;
drop policy if exists outbound_hold_wall on outbound_hold;
create policy outbound_hold_wall on outbound_hold for all to public
  using (tenant_id = (select tenant_id from app_user where id::text = current_setting('app.user_id', true)) or current_setting('app.user_id', true) is null or current_setting('app.user_id', true) = '')
  with check (tenant_id = (select tenant_id from app_user where id::text = current_setting('app.user_id', true)) or current_setting('app.user_id', true) is null or current_setting('app.user_id', true) = '');

-- The engine's sends and what follows a decision run as the automation role (migration 071).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'conveyi_automation') then
    grant select, insert, update on outbound_hold to conveyi_automation;
    grant select, update on person_action to conveyi_automation;
  end if;
end $$;

comment on table person_action is 'What a person did on a case, with the events it appended: what Undo takes back.';
comment on table outbound_hold is 'Emails and WhatsApp messages waiting two minutes before they go; contents cleared once sent or cancelled.';
