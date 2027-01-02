-- What each of a firm's own tasks in Clio or Actionstep means here (lib/server/integrations/intouch/task-steps.ts), as
-- intouch_connection.task_map already holds for InTouch: step -> task names, approved by an admin before it is used.
alter table pms_connection add column if not exists task_map jsonb;
comment on column pms_connection.task_map is 'Step key -> task names, one to a line, or none; __approvedAt and __approvedBy once an admin has approved it.';

-- The first buyer's National Insurance number and date of birth, given by the client in their portal for the SDLT return
-- (question 49). Encrypted, like the portal's own token.
alter table client_portal add column if not exists tax_identity_enc text;
comment on column client_portal.tax_identity_enc is 'Encrypted {name, niNumber, born} for the SDLT return (lib/server/case-papers-facts.ts).';

-- On the firm's bills.
alter table tenant add column if not exists vat_number text;
comment on column tenant.vat_number is 'VAT registration number, for the final bill (lib/server/engine/case-papers.ts).';
