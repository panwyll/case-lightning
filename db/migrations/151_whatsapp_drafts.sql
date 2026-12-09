-- Drafts To Approve on WhatsApp (lib/server/comms/staff-approvals.ts, docs/whatsapp.md): a person who turns it on gets
-- each standard draft on their cases on their phone, with Send / Don't Send / Later buttons. Off until they turn it on.
alter table app_user add column if not exists whatsapp_drafts boolean not null default false;
