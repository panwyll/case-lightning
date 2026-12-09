-- What each person hears about on WhatsApp (lib/server/comms/staff-whatsapp.ts, docs/whatsapp.md "The firm's people"):
--   level   critical: Critical cases (and serious issues, dates at risk) · delayed: Blocked and Delayed too
--   scope   mine: their own cases · people: their own and the people they choose · all: every case (admins only)
alter table app_user add column if not exists whatsapp_alert_level text not null default 'critical';
alter table app_user add column if not exists whatsapp_alert_scope text not null default 'mine';
alter table app_user add column if not exists whatsapp_alert_people uuid[] not null default '{}';
alter table app_user drop constraint if exists app_user_whatsapp_alert_level_check;
alter table app_user add constraint app_user_whatsapp_alert_level_check check (whatsapp_alert_level in ('critical', 'delayed'));
alter table app_user drop constraint if exists app_user_whatsapp_alert_scope_check;
alter table app_user add constraint app_user_whatsapp_alert_scope_check check (whatsapp_alert_scope in ('mine', 'people', 'all'));
