-- =============================================================================
-- D-062: Al Wasl Intelligence — Claude-powered assistant over typed tools (supersedes the provider and the "no write
-- tools" parts of D-011; CLAUDE.md rule 15 amended accordingly).
--   * The model never sees or writes SQL. It calls registered, Zod-validated tools; READ tools run as the signed-in
--     staff member (RLS + permissions), WRITE tools only create a PROPOSAL. Nothing changes until the staff member
--     confirms the proposal; the confirmed change then runs through the same SQL functions / statements as the app.
--   * ai_conversations: the full Messages API transcript (content blocks, append-only) per staff member — private.
--   * ai_tool_executions: every tool call (name, validated args, outcome, latency, rows) — immutable log.
--   * ai_action_proposals: pending → confirmed / rejected / failed / expired; args never change; audited.
-- =============================================================================

create table app.ai_conversations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  user_id         uuid not null,
  title           text not null default 'New conversation' check (length(title) between 1 and 160),
  messages        jsonb not null default '[]'::jsonb check (jsonb_typeof(messages) = 'array'),
  input_tokens    bigint not null default 0,
  output_tokens   bigint not null default 0,
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id)
);
create index ai_conversations_user_idx on app.ai_conversations (organization_id, user_id, updated_at desc);

create table app.ai_tool_executions (
  id              bigint generated always as identity primary key,
  organization_id uuid not null references app.organizations(id),
  user_id         uuid not null,
  conversation_id uuid,
  tool            text not null check (tool ~ '^[a-z_]{2,60}$'),
  kind            text not null check (kind in ('read','proposal')),
  args            jsonb not null,
  ok              boolean not null,
  error           text check (error is null or length(error) <= 500),
  row_count       int,
  latency_ms      int not null,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, conversation_id) references app.ai_conversations(organization_id, id)
);
create index ai_tool_executions_org_idx on app.ai_tool_executions (organization_id, created_at desc);

create table app.ai_action_proposals (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  user_id         uuid not null,
  conversation_id uuid,
  tool            text not null check (tool ~ '^[a-z_]{2,60}$'),
  args            jsonb not null,
  summary         jsonb not null,
  status          text not null default 'pending' check (status in ('pending','confirmed','rejected','failed','expired')),
  result          jsonb,
  error           text check (error is null or length(error) <= 500),
  expires_at      timestamptz not null default now() + interval '30 minutes',
  decided_at      timestamptz,
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, conversation_id) references app.ai_conversations(organization_id, id),
  check ((status = 'pending') = (decided_at is null))
);
create index ai_action_proposals_conv_idx on app.ai_action_proposals (conversation_id, created_at);

-- Proposals: only the decision fields change, once, from pending.
create or replace function app_private.guard_ai_proposals()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.status <> 'pending' or new.args <> old.args or new.tool <> old.tool or new.user_id <> old.user_id
     or new.summary <> old.summary then
    raise exception 'proposals are immutable once decided' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger ai_action_proposals_guard before update or delete on app.ai_action_proposals for each row execute function app_private.guard_ai_proposals();
create trigger ai_tool_executions_immutable before update or delete on app.ai_tool_executions for each row execute function app_private.immutable_document();

-- Conversations are append-only transcripts: messages may only grow (prefix preserved), never be rewritten.
create or replace function app_private.guard_ai_conversations()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (jsonb_array_length(new.messages) < jsonb_array_length(old.messages)
     or (select coalesce(jsonb_agg(x.e order by x.i), '[]'::jsonb) from jsonb_array_elements(new.messages) with ordinality x(e, i)
          where x.i <= jsonb_array_length(old.messages)) <> old.messages
     or new.user_id <> old.user_id) then
    raise exception 'conversation history is append-only' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger ai_conversations_guard before update on app.ai_conversations for each row execute function app_private.guard_ai_conversations();

do $$
declare t text;
begin
  foreach t in array array['ai_conversations','ai_tool_executions','ai_action_proposals'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    if t <> 'ai_tool_executions' then
      execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()', t || '_demo_flag', t);
    end if;
  end loop;
end $$;
create trigger audit_ai_action_proposals after insert or update on app.ai_action_proposals for each row execute function app_private.audit_row();
create trigger ai_conversations_touch before update on app.ai_conversations for each row execute function app_private.touch_updated_at();

-- Each staff member sees only their own conversations and proposals; the tool log is also readable by audit.read.
create policy ai_conversations_select on app.ai_conversations for select to authenticated
  using (user_id = app_private.current_user_id() and app_private.has_permission(organization_id, 'dashboard.access'));
grant insert (organization_id, user_id, title, messages) on app.ai_conversations to authenticated;
grant update (title, messages, input_tokens, output_tokens) on app.ai_conversations to authenticated;
create policy ai_conversations_insert on app.ai_conversations for insert to authenticated
  with check (user_id = app_private.current_user_id() and app_private.has_permission(organization_id, 'dashboard.access'));
create policy ai_conversations_update on app.ai_conversations for update to authenticated
  using (user_id = app_private.current_user_id()) with check (user_id = app_private.current_user_id());

create policy ai_tool_executions_select on app.ai_tool_executions for select to authenticated
  using (user_id = app_private.current_user_id() or app_private.has_permission(organization_id, 'audit.read'));
grant insert (organization_id, user_id, conversation_id, tool, kind, args, ok, error, row_count, latency_ms) on app.ai_tool_executions to authenticated;
create policy ai_tool_executions_insert on app.ai_tool_executions for insert to authenticated
  with check (user_id = app_private.current_user_id() and app_private.has_permission(organization_id, 'dashboard.access'));

create policy ai_action_proposals_select on app.ai_action_proposals for select to authenticated
  using (user_id = app_private.current_user_id() or app_private.has_permission(organization_id, 'audit.read'));
grant insert (organization_id, user_id, conversation_id, tool, args, summary) on app.ai_action_proposals to authenticated;
grant update (status, result, error, decided_at) on app.ai_action_proposals to authenticated;
create policy ai_action_proposals_insert on app.ai_action_proposals for insert to authenticated
  with check (user_id = app_private.current_user_id() and app_private.has_permission(organization_id, 'dashboard.access'));
create policy ai_action_proposals_update on app.ai_action_proposals for update to authenticated
  using (user_id = app_private.current_user_id()) with check (user_id = app_private.current_user_id());
