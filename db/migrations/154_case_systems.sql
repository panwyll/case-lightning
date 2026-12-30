-- Case systems with a public, OAuth API: Clio and Actionstep (docs/case-systems.md).
--
-- One shared shape for every such system, rather than a table and a column per vendor as LEAP and InTouch have:
-- the connector code is shared too (lib/server/integrations/pms), and only each vendor's client and mapping differ.
-- A firm keeps its cases in one system, but nothing here stops two (one row per firm and system).

create table if not exists pms_connection (
  tenant_id          uuid not null references tenant(id) on delete cascade,
  system             text not null,                        -- clio | actionstep
  status             text not null default 'DISCONNECTED', -- CONNECTED | DISCONNECTED | ERROR
  status_detail      text,
  tokens_enc         text,                                 -- encryptSecret(JSON PmsTokens), never shown
  api_base_url       text,                                 -- where this firm's data lives (Clio region, Actionstep's api_endpoint)
  account_id         text,
  account_name       text,
  connected_by       uuid references app_user(id),
  connected_at       timestamptz,
  matters_since      timestamptz,                          -- watermark for the matter poll
  last_sync_at       timestamptz,
  last_sync_detail   jsonb,
  -- Which practice areas (Clio) or action types (Actionstep) are conveyancing. Empty: read by name.
  practice_areas     text[] not null default '{}',
  -- Write-back, each off until the firm turns it on.
  documents_writeback boolean not null default false,
  notes_writeback     boolean not null default false,
  emails_writeback    boolean not null default false,
  tasks_writeback     boolean not null default false,
  -- New cases opened in CONVEYi are opened there too (lib/server/integrations/case-system.ts).
  create_cases        boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  primary key (tenant_id, system)
);

alter table matter add column if not exists pms_system text;
alter table matter add column if not exists pms_matter_id text;
alter table matter add column if not exists pms_synced_at timestamptz;
create unique index if not exists matter_pms_id_idx on matter (tenant_id, pms_system, pms_matter_id) where pms_matter_id is not null;

alter table document add column if not exists pms_document_id text;
create unique index if not exists document_pms_id_idx on document (tenant_id, pms_document_id) where pms_document_id is not null;

alter table matter_contact add column if not exists pms_contact_id text;

-- Every fact already taken from the system, and everything already written back to it, keyed on the system's id
-- (or our event id): a document, a note, a task lands exactly once however often the sync runs.
create table if not exists pms_applied (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  system      text not null,
  matter_id   uuid references matter(id) on delete cascade,
  kind        text not null,      -- document | status_in | document_out | note_out | email_out | task_out
  external_id text not null,
  detail      text,
  applied_at  timestamptz not null default now()
);
create unique index if not exists pms_applied_key on pms_applied (tenant_id, system, kind, external_id);
create index if not exists pms_applied_matter_idx on pms_applied (tenant_id, matter_id, applied_at desc);

alter table pms_connection enable row level security;
alter table pms_applied enable row level security;
-- The sync runs as the automation role with no user bound, like InTouch's and LEAP's.
drop policy if exists pms_connection_all on pms_connection;
create policy pms_connection_all on pms_connection for all to public using (true) with check (true);
drop policy if exists pms_applied_all on pms_applied;
create policy pms_applied_all on pms_applied for all to public using (true) with check (true);

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'conveyi_automation') then
    execute 'grant select, insert, update, delete on pms_connection, pms_applied to conveyi_automation';
  end if;
end $$;

-- Clio and Actionstep are systems of record for a case's contacts, as LEAP and InTouch are (migration 079's guard).
create or replace function matter_contact_automation_guard() returns trigger language plpgsql as $$
declare own_record boolean;
begin
  if current_user <> 'conveyi_automation' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    raise exception 'automation may not delete a contact (migration 079, 154)' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    -- A new contact from email traffic starts with no role (UNKNOWN): seen, not trusted.
    -- Only a system of record may add one with a role.
    if coalesce(new.role, 'UNKNOWN') <> 'UNKNOWN' and coalesce(new.source, '') not in ('LEAP','INTOUCH','CLIO','ACTIONSTEP') then
      raise exception 'automation may add a contact only without a role, unless it comes from a case system (LEAP, InTouch, Clio, Actionstep) (migration 079, 154)' using errcode = '42501';
    end if;
    return new;
  end if;
  -- A system of record updating its own contact, or adopting one first seen on email.
  own_record := new.source in ('LEAP','INTOUCH','CLIO','ACTIONSTEP') and (new.source = old.source or coalesce(old.source, '') like 'EMAIL%');
  if new.email is distinct from old.email or new.matter_id is distinct from old.matter_id or new.tenant_id is distinct from old.tenant_id then
    raise exception 'automation may not change a contact''s email or case (migration 079, 154)' using errcode = '42501';
  end if;
  if old.phone is not null and new.phone is distinct from old.phone and not own_record then
    raise exception 'automation may not change a phone number on file (migration 079, 154)' using errcode = '42501';
  end if;
  if new.role is distinct from old.role and old.role <> 'UNKNOWN' and not own_record then
    raise exception 'automation may not change a contact''s role (migration 079, 154)' using errcode = '42501';
  end if;
  if new.source is distinct from old.source and old.source is not null and not (old.source like 'EMAIL%' and new.source in ('LEAP','INTOUCH','CLIO','ACTIONSTEP')) then
    raise exception 'automation may not change where a contact came from (migration 079, 154)' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists matter_contact_automation_guard_trg on matter_contact;
create trigger matter_contact_automation_guard_trg before insert or update or delete on matter_contact
  for each row execute function matter_contact_automation_guard();

comment on table pms_connection is 'One connection per firm and case system (Clio, Actionstep): OAuth tokens (encrypted), where its data lives, the sync watermark and the write-back switches.';
comment on table pms_applied is 'Idempotency ledger for Clio and Actionstep: every fact taken in and every record written back, keyed on the system''s id or our event id.';
comment on column tenant.case_system is 'intouch | leap | clio | actionstep | other | none: where the firm keeps its cases.';
