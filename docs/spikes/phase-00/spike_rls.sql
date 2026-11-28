-- Emulates Supabase: role `authenticated`, claims in request.jwt.claims
set search_path = spike, public;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create table organization_members (organization_id uuid not null references organizations(id), user_id uuid not null, role text not null, primary key (organization_id, user_id));
insert into organization_members values ('00000000-0000-0000-0000-0000000000a1','11111111-1111-1111-1111-111111111111','receptionist'),
                                        ('00000000-0000-0000-0000-0000000000b2','22222222-2222-2222-2222-222222222222','owner');
create or replace function current_user_id() returns uuid language sql stable as $$
  -- FIX (found by this spike): a previously SET LOCAL GUC reads back as '' not NULL; cast '' first-guard.
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
create or replace function is_member(org uuid) returns boolean language sql stable security definer set search_path = spike as $$
  select exists (select 1 from organization_members m where m.organization_id = org and m.user_id = current_user_id()) $$;
alter table bookings enable row level security;
alter table bookings force row level security;
create policy bookings_member_read on bookings for select to authenticated using (is_member(organization_id));
grant usage on schema spike to authenticated; grant select on bookings to authenticated;
-- org B gets one booking so isolation is observable
insert into physical_units (organization_id, code) values ('00000000-0000-0000-0000-0000000000b2','B-UNIT-2');
insert into facility_resources (organization_id, code) values ('00000000-0000-0000-0000-0000000000b2','B-PITCH');
insert into bookings (organization_id, resource_id, period, status) select organization_id, id, tstzrange('2026-12-20 14:00Z','2026-12-20 15:00Z'), 'confirmed' from facility_resources where code='B-PITCH';
