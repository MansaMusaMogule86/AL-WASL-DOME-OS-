set search_path = spike, public;
\set A '''00000000-0000-0000-0000-0000000000a1'''
\set B '''00000000-0000-0000-0000-0000000000b2'''
create or replace function r(c text) returns uuid language sql as $$ select id from facility_resources where code=c $$;
create or replace function try(label text, expect_ok boolean, q text) returns text language plpgsql as $$
begin execute q; return case when expect_ok then 'PASS ' else 'FAIL ' end || label || ' (succeeded)';
exception when others then return case when expect_ok then 'FAIL ' else 'PASS ' end || label || ' [' || sqlstate || ': ' || sqlerrm || ']'; end $$;
-- times in UTC; 14:00Z = 18:00 Asia/Dubai
select try('T1 book Pitch-1 18:00-19:00 GST', true, format($q$select create_booking(%L,r('PITCH-1'),'2026-12-01 14:00Z','2026-12-01 15:00Z')$q$, :A));
select try('T2 Full Dome overlapping Pitch-1 is rejected', false, format($q$select create_booking(%L,r('FULL-DOME'),'2026-12-01 14:30Z','2026-12-01 15:30Z')$q$, :A));
select try('T3 Pitch-2 same time allowed (independent unit)', true, format($q$select create_booking(%L,r('PITCH-2'),'2026-12-01 14:00Z','2026-12-01 15:00Z')$q$, :A));
select try('T4 adjacent [15:00,16:00) Pitch-1 allowed (half-open ranges)', true, format($q$select create_booking(%L,r('PITCH-1'),'2026-12-01 15:00Z','2026-12-01 16:00Z')$q$, :A));
select try('T5 Full Dome on free window', true, format($q$select create_booking(%L,r('FULL-DOME'),'2026-12-01 17:00Z','2026-12-01 18:30Z')$q$, :A));
select try('T6 Pitch-3 inside Full Dome window rejected', false, format($q$select create_booking(%L,r('PITCH-3'),'2026-12-01 18:00Z','2026-12-01 18:30Z')$q$, :A));
select try('T7 Outdoor unaffected by Full Dome', true, format($q$select create_booking(%L,r('OUTDOOR-5'),'2026-12-01 17:00Z','2026-12-01 18:30Z')$q$, :A));
select try('T8 misaligned 14:10 rejected', false, format($q$select create_booking(%L,r('PITCH-3'),'2026-12-01 14:10Z','2026-12-01 15:10Z')$q$, :A));
select try('T9 active hold blocks', true, format($q$select create_booking(%L,r('PITCH-3'),'2026-12-02 14:00Z','2026-12-02 15:00Z', 600)$q$, :A));
select try('T9b competing booking vs live hold rejected', false, format($q$select create_booking(%L,r('FULL-DOME'),'2026-12-02 14:00Z','2026-12-02 15:00Z')$q$, :A));
update bookings set hold_expires_at = now() - interval '1 second' where status='held';
select try('T10 expired hold is released and slot rebooked', true, format($q$select create_booking(%L,r('FULL-DOME'),'2026-12-02 14:00Z','2026-12-02 15:00Z')$q$, :A));
select try('T11 cross-org mapping rejected by composite FK', false, format($q$insert into facility_resource_mappings values (%L, r('PITCH-1'), (select id from physical_units where code='B-UNIT'))$q$, :A));
select try('T12 empty/inverted range rejected', false, format($q$select create_booking(%L,r('PITCH-1'),'2026-12-03 15:00Z','2026-12-03 14:00Z')$q$, :A));
select try('T13 org B cannot book org A resource', false, format($q$select create_booking(%L,r('PITCH-1'),'2026-12-04 14:00Z','2026-12-04 15:00Z')$q$, :B));
select b.status, count(*) from bookings b group by 1 order by 1;
