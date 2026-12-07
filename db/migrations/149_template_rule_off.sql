-- 149: outbound rules a firm has switched off for one of its own templates (docs/document-rules/outbound.md §0.3).
-- Saving an edited template runs it through the outbound rules for its kind; a rule it breaks must be fixed, or
-- switched off here for that template with a reason. Sends written from the template then skip exactly these rules.
-- The rules that can never be switched off (message_guard, death_stop, no_tipping_off, details_match, no_markers) are
-- refused by the app; a row for one would be ignored by the send anyway (outbound-rules.ts ruleCanBeTurnedOff).
-- One table for both kinds of template: an Email Templates row (template) or a Doc Packs document (doc_template).
create table if not exists template_rule_off (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenant(id) on delete cascade,
  template_id     uuid references template(id) on delete cascade,
  doc_template_id uuid references doc_template(id) on delete cascade,
  rule_id         text not null,
  reason          text not null check (length(btrim(reason)) >= 10),
  by_user         uuid references app_user(id) on delete set null,
  at              timestamptz not null default now(),
  check ((template_id is null) <> (doc_template_id is null))
);
create unique index if not exists template_rule_off_email_uq on template_rule_off (template_id, rule_id) where template_id is not null;
create unique index if not exists template_rule_off_doc_uq on template_rule_off (doc_template_id, rule_id) where doc_template_id is not null;
create index if not exists template_rule_off_tenant_idx on template_rule_off (tenant_id);

alter table template_rule_off enable row level security;
drop policy if exists template_rule_off_wall on template_rule_off;
create policy template_rule_off_wall on template_rule_off for all to public
  using (tenant_id = (select tenant_id from app_user where id::text = current_setting('app.user_id', true)) or current_setting('app.user_id', true) is null or current_setting('app.user_id', true) = '')
  with check (tenant_id = (select tenant_id from app_user where id::text = current_setting('app.user_id', true)) or current_setting('app.user_id', true) is null or current_setting('app.user_id', true) = '');

-- The engine's sends run as the automation role (migration 071) and read which rules to skip.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'conveyi_automation') then
    grant select on template_rule_off to conveyi_automation;
  end if;
end $$;

comment on table template_rule_off is 'Outbound rules a firm switched off for one template (who, when, why); sends from that template skip them.';
