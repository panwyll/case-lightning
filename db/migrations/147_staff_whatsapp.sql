-- WhatsApp for the firm's own people (lib/server/comms/staff-whatsapp.ts): a fee earner can have urgent alerts on their
-- mobile, and a manager a daily or weekly heads-up. Each person turns these on for themselves on their account page.

alter table app_user add column if not exists whatsapp_phone   text;                           -- digits, E.164 without +
alter table app_user add column if not exists whatsapp_alerts  boolean not null default false; -- urgent alerts on their cases
alter table app_user add column if not exists whatsapp_summary text not null default 'off';    -- off | daily | weekly (admins)
-- Nothing goes to a number until its owner proves it: they send CONFIRM <code> from that phone to the firm's number.
alter table app_user add column if not exists whatsapp_confirm_code text;
alter table app_user add column if not exists whatsapp_confirmed_at timestamptz;

-- Each alert or summary once per person: a case that stays Critical is told once, not on every change.
create table if not exists staff_whatsapp_sent (
  tenant_id  uuid not null references tenant(id) on delete cascade,
  user_id    uuid not null references app_user(id) on delete cascade,
  key        text not null,                 -- critical:<matter>:<reason> | at_risk:<issue> | fraud:<message> | summary:<date>
  sent_at    timestamptz not null default now(),
  primary key (user_id, key)
);

-- Every template the firm has submitted to Meta, with where each stands: { name: PENDING | APPROVED | REJECTED }.
alter table whatsapp_connection add column if not exists templates jsonb;

alter table staff_whatsapp_sent enable row level security;
drop policy if exists staff_whatsapp_sent_all on staff_whatsapp_sent;
create policy staff_whatsapp_sent_all on staff_whatsapp_sent for all to public using (true) with check (true);

-- Alerts go from the engine's follow-on work and the cron, as the automation role.
grant select, insert, update, delete on staff_whatsapp_sent to conveyi_automation;
grant select on app_user to conveyi_automation;
