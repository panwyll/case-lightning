-- The app's own database login (conveyi_app, db/supabase/app-role.sql) runs without BYPASSRLS, so the ethical wall
-- (068) applies to it. Tables that 024 locked down for Supabase's public API (row-level security on, no policy, or
-- only the automation role's) would then be invisible to the app: firms, people, the audit log. Each gets one policy
-- for conveyi_app alone, which keeps them exactly as reachable as they are today under postgres. Tables guarded by
-- the wall, or by any other rule of their own, are left as they are.
--
-- Safe to run again, and run it again after any migration that adds a locked-down table. Does nothing until
-- conveyi_app exists. /api/v1/health lists any table the app cannot see (appBlind).

create or replace function open_locked_tables_to_app() returns int language plpgsql as $$
declare
  r record;
  n int := 0;
begin
  if not exists (select 1 from pg_roles where rolname = 'conveyi_app') then return 0; end if;
  for r in
    select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
      and not exists (
        select 1 from pg_policies p
        where p.schemaname = 'public' and p.tablename = c.relname and p.policyname not in ('automation_access', 'app_access')
      )
  loop
    execute format('drop policy if exists app_access on %I', r.relname);
    execute format('create policy app_access on %I for all to conveyi_app using (true) with check (true)', r.relname);
    n := n + 1;
  end loop;
  return n;
end $$;

select open_locked_tables_to_app();

-- Rebuilding a materialized view needs its owner. The nightly analytics refresh calls this instead, so it works
-- from the app's own login too.
create or replace function refresh_usage_daily() returns void language sql security definer set search_path = public as $$
  refresh materialized view mv_usage_daily;
$$;
revoke all on function refresh_usage_daily() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'conveyi_app') then execute 'grant execute on function refresh_usage_daily() to conveyi_app'; end if;
end $$;
