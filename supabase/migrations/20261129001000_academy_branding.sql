-- =============================================================================
-- Phase 03 / Migration 1000: academy branding — stable slug & logo management.
-- Adds a stable per-organization slug for deterministic logo mapping, plus
-- logo_mode ('default' | 'custom' | 'none') and logo_storage_path for
-- owner/manager-uploaded logos stored in the private `academy-logos` bucket.
-- =============================================================================

alter table app.academies
  add column slug text,
  add column logo_mode text not null default 'default'
    check (logo_mode in ('default', 'custom', 'none')),
  add column logo_storage_path text
    check (
      logo_storage_path is null
      or (
        logo_storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|webp|svg)$'
        and length(logo_storage_path) <= 200
      )
    ),
  add constraint academies_logo_mode_path_check check (
    (logo_mode = 'custom' and logo_storage_path is not null)
    or (logo_mode <> 'custom' and logo_storage_path is null)
  );

-- Helper: derive a URL-safe slug from an academy's English name.
create or replace function app_private.slugify_academy_name(input_name text, fallback_id uuid)
returns text
language plpgsql
immutable
as $$
declare
  base text;
begin
  base := trim(both '-' from regexp_replace(lower(coalesce(input_name, '')), '[^a-z0-9]+', '-', 'g'));
  if length(base) < 2 then
    base := 'academy-' || left(fallback_id::text, 8);
  end if;
  return left(base, 140);
end;
$$;

-- Backfill existing academy rows deterministically without modifying status fields.
update app.academies
   set slug = app_private.slugify_academy_name(name_en, id)
 where slug is null;

-- Resolve any accidental slug collisions within the same organization.
with dupes as (
  select id,
         row_number() over (partition by organization_id, slug order by created_at, id) as rn
    from app.academies
)
update app.academies a
   set slug = left(a.slug, 130) || '-' || left(a.id::text, 6)
  from dupes d
 where a.id = d.id
   and d.rn > 1;

alter table app.academies
  alter column slug set not null,
  add constraint academies_slug_format_check check (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and length(slug) between 2 and 160
  );

create unique index academies_org_slug_uniq on app.academies (organization_id, slug);

-- Auto-populate stable slug on insert when omitted by callers.
create or replace function app_private.academies_ensure_slug()
returns trigger
language plpgsql
as $$
declare
  candidate text;
begin
  if new.slug is null or btrim(new.slug) = '' then
    candidate := app_private.slugify_academy_name(new.name_en, new.id);
    if exists (
      select 1 from app.academies
       where organization_id = new.organization_id
         and slug = candidate
         and id <> new.id
    ) then
      candidate := left(candidate, 130) || '-' || left(new.id::text, 6);
    end if;
    new.slug := candidate;
  end if;
  return new;
end;
$$;

create trigger academies_ensure_slug before insert on app.academies
  for each row execute function app_private.academies_ensure_slug();

-- Allow authorized staff (RLS: academies.manage) to update logo fields.
grant update (logo_mode, logo_storage_path) on app.academies to authenticated;

-- Private Supabase Storage bucket & org-scoped RLS policies (skipped on plain Postgres test shim).
do $$
begin
  if exists (
    select 1 from information_schema.tables
     where table_schema = 'storage' and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'academy-logos',
      'academy-logos',
      false,
      2097152,
      array['image/png', 'image/webp', 'image/svg+xml']
    )
    on conflict (id) do update
      set public = false,
          file_size_limit = 2097152,
          allowed_mime_types = array['image/png', 'image/webp', 'image/svg+xml'];
  end if;

  if exists (
    select 1 from information_schema.tables
     where table_schema = 'storage' and table_name = 'objects'
  ) then
    if not exists (
      select 1 from pg_policies
       where schemaname = 'storage' and tablename = 'objects' and policyname = 'academy_logos_select'
    ) then
      create policy academy_logos_select on storage.objects for select to authenticated
        using (
          bucket_id = 'academy-logos'
          and array_length(storage.foldername(name), 1) >= 2
          and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
          and app_private.has_permission(((storage.foldername(name))[1])::uuid, 'academies.read')
        );
    end if;

    if not exists (
      select 1 from pg_policies
       where schemaname = 'storage' and tablename = 'objects' and policyname = 'academy_logos_insert'
    ) then
      create policy academy_logos_insert on storage.objects for insert to authenticated
        with check (
          bucket_id = 'academy-logos'
          and array_length(storage.foldername(name), 1) >= 2
          and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
          and app_private.has_permission(((storage.foldername(name))[1])::uuid, 'academies.manage')
        );
    end if;

    if not exists (
      select 1 from pg_policies
       where schemaname = 'storage' and tablename = 'objects' and policyname = 'academy_logos_update'
    ) then
      create policy academy_logos_update on storage.objects for update to authenticated
        using (
          bucket_id = 'academy-logos'
          and array_length(storage.foldername(name), 1) >= 2
          and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
          and app_private.has_permission(((storage.foldername(name))[1])::uuid, 'academies.manage')
        )
        with check (
          bucket_id = 'academy-logos'
          and array_length(storage.foldername(name), 1) >= 2
          and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
          and app_private.has_permission(((storage.foldername(name))[1])::uuid, 'academies.manage')
        );
    end if;

    if not exists (
      select 1 from pg_policies
       where schemaname = 'storage' and tablename = 'objects' and policyname = 'academy_logos_delete'
    ) then
      create policy academy_logos_delete on storage.objects for delete to authenticated
        using (
          bucket_id = 'academy-logos'
          and array_length(storage.foldername(name), 1) >= 2
          and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
          and app_private.has_permission(((storage.foldername(name))[1])::uuid, 'academies.manage')
        );
    end if;
  end if;
end $$;
