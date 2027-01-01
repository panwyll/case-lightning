-- 155: quotes, before a case exists (docs/spec/quotes.md). Priced from the firm's fee scale, sent from the person's own
-- mailbox, followed up from the Tasks page, and turned into a case when the client accepts.
create table if not exists quote (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenant(id) on delete cascade,
  client_name     text not null,
  client_email    text not null,
  client_phone    text,
  property_address text,
  kind            text not null check (kind in ('purchase', 'sale', 'remortgage', 'transfer')),
  price_pennies   bigint check (price_pennies is null or price_pennies >= 0),
  facts           jsonb not null default '{}'::jsonb,
  lines           jsonb not null default '[]'::jsonb,
  tax_pennies     bigint,
  status          text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'declined')),
  sent_at         timestamptz,
  follow_ups      integer not null default 0,
  follow_up_on    date,
  valid_until     date,
  closed_at       timestamptz,
  closed_reason   text,
  matter_id       uuid references matter(id) on delete set null,
  created_by      uuid references app_user(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists quote_tenant_status_idx on quote (tenant_id, status, follow_up_on);

alter table quote enable row level security;
drop policy if exists quote_wall on quote;
create policy quote_wall on quote for all to public
  using (tenant_id = (select tenant_id from app_user where id::text = current_setting('app.user_id', true)) or current_setting('app.user_id', true) is null or current_setting('app.user_id', true) = '')
  with check (tenant_id = (select tenant_id from app_user where id::text = current_setting('app.user_id', true)) or current_setting('app.user_id', true) is null or current_setting('app.user_id', true) = '');

comment on table quote is 'A quote for conveyancing work, sent and followed up before there is a case; matter_id once it became one.';
