-- =============================================================================
-- AL WASL DOME OS — Phase 01 / Migration 0100: foundation
-- Schemas, server role, request-context helpers.
-- Design: docs/DECISIONS.md D-004 (withRls), D-019 (app schema), D-020 (app_server)
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists btree_gist with schema extensions;

-- Application tables live in `app`, which is NOT exposed through the Supabase
-- Data API (config.toml [api].schemas). All access goes through the Next.js
-- server via withRls(). Security helpers live in `app_private`.
create schema if not exists app;
create schema if not exists app_private;

revoke all on schema app from public;
revoke all on schema app_private from public;
grant usage on schema app to authenticated;
grant usage on schema app_private to authenticated;

-- -----------------------------------------------------------------------------
-- app_server: the role the Next.js server connects as (D-020).
-- NOINHERIT + no table grants: it can do nothing until it executes
-- `SET LOCAL ROLE authenticated` inside withRls(). Forgetting withRls() fails
-- closed ("permission denied") instead of bypassing RLS.
-- LOGIN/PASSWORD are set out-of-band by an operator, never in migrations.
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_server') then
    create role app_server nologin noinherit;
  end if;
end $$;
grant authenticated to app_server;

-- -----------------------------------------------------------------------------
-- Request-context helpers. Claims are written by withRls() from a JWT that the
-- server verified; they are never taken from client input.
-- NOTE: a GUC reset after SET LOCAL reads back as '' (not NULL) — Phase 00 spike
-- defect — hence nullif() before every cast.
-- -----------------------------------------------------------------------------
create or replace function app_private.claims()
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;

create or replace function app_private.current_user_id()
returns uuid
language sql stable
set search_path = ''
as $$
  select nullif(app_private.claims() ->> 'sub', '')::uuid
$$;

-- Authenticator assurance level from the verified Supabase JWT: 'aal1' | 'aal2'.
create or replace function app_private.current_aal()
returns text
language sql stable
set search_path = ''
as $$
  select coalesce(app_private.claims() ->> 'aal', 'aal1')
$$;

create or replace function app_private.request_id()
returns text
language sql stable
set search_path = ''
as $$
  select nullif(current_setting('app.request_id', true), '')
$$;

grant execute on function app_private.claims() to authenticated;
grant execute on function app_private.current_user_id() to authenticated;
grant execute on function app_private.current_aal() to authenticated;
grant execute on function app_private.request_id() to authenticated;

-- Generic updated_at maintenance.
create or replace function app_private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;
