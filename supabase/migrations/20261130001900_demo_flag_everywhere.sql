-- =============================================================================
-- Rule 12 hardening: every row created in a DEMO organization is flagged is_demo, whatever path created it.
-- Scope: tables whose own insert policy does not already decide is_demo. Found while loading DEMO sample content into the hosted DEMO organization: app.create_booking never passed
-- p_is_demo, and teams / competitions / events / party packages had no way to inherit the flag, so DEMO rows were
-- stored as is_demo = false. This trigger only ever ADDS the flag (is_demo := is_demo OR org.is_demo), so a row that an
-- operator script explicitly marked DEMO is never cleared. Existing rows in DEMO organizations are backfilled.
-- =============================================================================

create or replace function app_private.force_demo_in_demo_org()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.is_demo then
    new.is_demo := coalesce((select o.is_demo from app.organizations o where o.id = new.organization_id), false);
  end if;
  return new;
end $$;
revoke all on function app_private.force_demo_in_demo_org() from public, anon, authenticated;

do $$
declare t text;
begin
  for t in
    select c.table_name
      from information_schema.columns c
      join information_schema.columns o on o.table_schema = c.table_schema and o.table_name = c.table_name
                                       and o.column_name = 'organization_id'
      join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name
                                       and tb.table_type = 'BASE TABLE'
     where c.table_schema = 'app' and c.column_name = 'is_demo'
       and not exists (select 1 from pg_trigger tg join pg_proc p on p.oid = tg.tgfoid
                        where tg.tgrelid = format('app.%I', c.table_name)::regclass and p.proname = 'inherit_demo_flag')
       -- Tables whose insert policy already governs is_demo (venues, facilities, pricing, academies…: DEMO rows come
       -- only from operator imports, D-034/D-045) keep their existing rule.
       and not exists (select 1 from pg_policies pp
                        where pp.schemaname = 'app' and pp.tablename = c.table_name and pp.cmd = 'INSERT'
                          and pp.with_check like '%is_demo%')
     order by 1
  loop
    execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()',
                   t || '_demo_flag', t);
    execute format('update app.%I x set is_demo = true from app.organizations o
                     where o.id = x.organization_id and o.is_demo and not x.is_demo', t);
  end loop;
end $$;
