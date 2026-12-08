-- Demo servers only (lib/server/dev-mailbox.ts): every email the stand-in mailbox "sends", kept so the demo can show it
-- in the Emails sidebar, the case's emails as one conversation. Nothing here is ever delivered. Prod never writes to it:
-- the stand-in mailbox is on only where localOnly() says so (lib/server/local-demo.ts).

create table if not exists dev_mail (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid references tenant(id) on delete cascade,
  matter_id       uuid references matter(id) on delete set null,
  from_user_id    uuid references app_user(id) on delete set null,
  to_list         jsonb not null default '[]'::jsonb,   -- addresses
  cc_list         jsonb not null default '[]'::jsonb,
  subject         text,
  body            text,                                   -- plain text
  conversation_id text,
  attachments     jsonb not null default '[]'::jsonb,   -- file names
  sent_at         timestamptz not null default now()
);
create index if not exists dev_mail_matter on dev_mail (matter_id, sent_at);
create index if not exists dev_mail_tenant on dev_mail (tenant_id, sent_at desc);

alter table dev_mail enable row level security;
drop policy if exists dev_mail_all on dev_mail;
create policy dev_mail_all on dev_mail for all to public using (true) with check (true);
grant select, insert, update, delete on dev_mail to conveyi_automation;
