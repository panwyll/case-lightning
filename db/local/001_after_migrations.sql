-- Local and dev-server databases only: what prod has that the migrations do not create (set on Supabase by hand).
-- Prod's default privileges give the automation role (071) every table made since: without them a newer table
-- (lender_profile, document_fact, task_seen…) is unreadable to automation, the failed read aborts the transaction, and
-- what the engine was doing is lost (a filed mortgage offer is received but never read). Run after the migrations.
grant select, insert, update, delete on all tables in schema public to conveyi_automation;
grant usage, select on all sequences in schema public to conveyi_automation;
alter default privileges in schema public grant select, insert, update, delete on tables to conveyi_automation;
alter default privileges in schema public grant usage, select on sequences to conveyi_automation;
