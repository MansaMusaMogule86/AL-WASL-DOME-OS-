set search_path = spike, public;
select 'superuser sees orgs: ' || count(distinct organization_id) from bookings;
begin; set local role authenticated; set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111"}';
select 'R1 user A sees only org A: ' || string_agg(distinct right(b.organization_id::text,2), ',') || ' rows=' || count(*) from bookings b ; commit;
begin; set local role authenticated; set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222"}';
select 'R2 user B sees only org B: ' || string_agg(distinct right(b.organization_id::text,2), ',') || ' rows=' || count(*) from bookings b ; commit;
begin; set local role authenticated;
select 'R3 no claims sees rows=' || count(*) from bookings; commit;
select 'R4 after COMMIT role reset to: ' || current_user || ', claims=' || coalesce(nullif(current_setting('request.jwt.claims', true),''),'<none>');
