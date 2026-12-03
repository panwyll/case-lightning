-- WhatsApp per firm (lib/server/comms/whatsapp-firm.ts). Each firm connects its own WhatsApp Business number on the
-- Meta Cloud API: messages come from the firm, and the firm owns its client conversations.

create table if not exists whatsapp_connection (
  tenant_id        uuid primary key references tenant(id) on delete cascade,
  phone_number_id  text not null,
  waba_id          text not null,
  display_phone    text,
  verified_name    text,
  credentials_enc  text not null,              -- { accessToken, appSecret }, encrypted
  verify_token     text not null,              -- Meta's webhook handshake, ours, per firm
  status           text not null default 'CONNECTED',
  status_detail    text,
  template_status  text,                       -- the update template at Meta: PENDING | APPROVED | REJECTED | null
  connected_at     timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- Meta lets a business write freely only within 24 hours of the person's last message to it.
create table if not exists whatsapp_window (
  tenant_id       uuid not null references tenant(id) on delete cascade,
  phone           text not null,               -- digits, E.164 without +
  last_inbound_at timestamptz not null,
  primary key (tenant_id, phone)
);

-- A message to a client outside that window: a template tells them it is there; it goes when they reply.
create table if not exists whatsapp_pending (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenant(id) on delete cascade,
  matter_id   uuid references matter(id) on delete cascade,
  phone       text not null,
  body        text not null,
  template    text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);
create index if not exists whatsapp_pending_open on whatsapp_pending (tenant_id, phone) where sent_at is null;

-- Every message a client sends, once (Meta retries): filed to its case, or waiting for a person when the number is on none.
create table if not exists whatsapp_inbound (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenant(id) on delete cascade,
  wa_message_id text not null,
  phone         text not null,
  profile_name  text,
  body          text,
  media         jsonb,                         -- { id, mimeType, fileName } for a photo or document
  matter_id     uuid references matter(id) on delete set null,
  received_at   timestamptz not null default now(),
  filed_at      timestamptz,
  set_aside_at  timestamptz
);
create unique index if not exists whatsapp_inbound_once on whatsapp_inbound (tenant_id, wa_message_id);

alter table whatsapp_connection enable row level security;
alter table whatsapp_window enable row level security;
alter table whatsapp_pending enable row level security;
alter table whatsapp_inbound enable row level security;
drop policy if exists whatsapp_connection_all on whatsapp_connection;
create policy whatsapp_connection_all on whatsapp_connection for all to public using (true) with check (true);
drop policy if exists whatsapp_window_all on whatsapp_window;
create policy whatsapp_window_all on whatsapp_window for all to public using (true) with check (true);
drop policy if exists whatsapp_pending_all on whatsapp_pending;
create policy whatsapp_pending_all on whatsapp_pending for all to public using (true) with check (true);
drop policy if exists whatsapp_inbound_all on whatsapp_inbound;
create policy whatsapp_inbound_all on whatsapp_inbound for all to public using (true) with check (true);

-- The webhook runs as the automation role with no user bound, as InTouch's does.
grant select, insert, update, delete on whatsapp_connection, whatsapp_window, whatsapp_pending, whatsapp_inbound to conveyi_automation;
