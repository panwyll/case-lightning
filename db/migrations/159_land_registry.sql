-- HM Land Registry per firm (docs/land-registry.md).
--
-- CONVEYi holds the certificate HM Land Registry issues it (env HMLR_CLIENT_CERT / HMLR_CLIENT_KEY). Each firm signs in
-- as itself: the user name and password of its own HM Land Registry portal account, stored encrypted with
-- APP_ENCRYPTION_KEY, so searches and official copies go to the firm's own direct debit.
create table if not exists land_registry_connection (
  tenant_id       uuid primary key references tenant(id) on delete cascade,
  credentials_enc text,                                 -- encryptSecret(JSON {username, password})
  username        text,
  status          text not null default 'DISCONNECTED', -- CONNECTED | DISCONNECTED | ERROR
  status_detail   text,
  connected_by    uuid references app_user(id),
  connected_at    timestamptz,
  updated_at      timestamptz not null default now()
);

alter table land_registry_connection enable row level security;
-- Results are collected on a schedule, as the automation role with no user bound.
drop policy if exists land_registry_connection_all on land_registry_connection;
create policy land_registry_connection_all on land_registry_connection for all to public using (true) with check (true);
grant select, insert, update, delete on land_registry_connection to conveyi_automation;

-- One order of a kind open on a case at a time: two clicks never pay twice.
-- (InfoTrack or HM Land Registry, whichever took it.)
create unique index if not exists integration_order_registry_open on integration_order (matter_id, kind)
  where provider in ('infotrack', 'hmlr') and kind in ('os1', 'k16', 'official_copies') and status = 'ORDERED';
create index if not exists integration_order_registry_due on integration_order (updated_at)
  where provider in ('infotrack', 'hmlr') and kind in ('os1', 'k16', 'official_copies') and status = 'ORDERED';

comment on table land_registry_connection is 'One HM Land Registry Business Gateway user per firm: its sign-in (encrypted) and whether it is connected.';
