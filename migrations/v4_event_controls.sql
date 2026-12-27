-- Christmas Lights Bingo — v4 event controls: single admin-card "Skip to Finale"
-- Additive migration for an existing v3 + bi-directional sync database.
-- Safe to run once on an existing Supabase project; preserves existing rows.
--
--   public.event_controls        private table, PK (event_key, test); RLS on; no anon/authenticated access
--   public.event_control_status  read-only view exposing only the 6 public status columns
--   public.trigger_skip_to_finale(p_event, p_card_id, p_test, p_admin_token, p_device_id) -> jsonb
--   register_cards               also accepts optional adminCardId / adminToken / adminTokenTest
--   wipe_event / wipe_all        also delete matching event_controls rows
--   dj_helper_events             kind check + anon insert policy also allow 'command_ack'

begin;

-- ---------------------------------------------------------------------------
-- 1. Private per-event control table
-- ---------------------------------------------------------------------------
create table if not exists public.event_controls (
  event_key text not null check (char_length(event_key) = 8),
  test boolean not null default false,
  event text not null check (char_length(event) between 1 and 120),
  admin_card_id text not null check (admin_card_id ~ '^[A-Za-z0-9]{1,16}$'),
  admin_token_hash text not null check (admin_token_hash ~ '^[0-9a-f]{64}$'),
  skip_to_finale_at timestamptz,
  skip_to_finale_seq bigint not null default 0,
  triggered_by_device_id text,
  updated_at timestamptz not null default now(),
  primary key (event_key, test)
);

alter table public.event_controls enable row level security;
revoke all on public.event_controls from anon, authenticated, public;
drop policy if exists event_controls_no_direct on public.event_controls;
create policy event_controls_no_direct
  on public.event_controls
  for all
  to anon, authenticated
  using (false)
  with check (false);

-- ---------------------------------------------------------------------------
-- 2. Read-only public status view (DJ helper polls this)
--    Owner-rights view (security_invoker = false) so anon can read the six
--    public columns while public.event_controls itself stays inaccessible.
--    security_barrier keeps the hidden columns from leaking through predicates.
-- ---------------------------------------------------------------------------
drop view if exists public.event_control_status;
create view public.event_control_status
  with (security_invoker = false, security_barrier = true)
  as
  select event_key,
         test,
         event,
         (skip_to_finale_at is not null) as skip_to_finale,
         case when skip_to_finale_at is null then null
              else event_key || ':' || (case when test then 'test' else 'live' end) || ':' || skip_to_finale_seq::text
         end as request_id,
         skip_to_finale_at as triggered_at,
         skip_to_finale_at,
         skip_to_finale_seq,
         updated_at
    from public.event_controls;
revoke all on public.event_control_status from anon, authenticated, public;
grant select on public.event_control_status to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. register_cards: optional admin card designation
--    p_payload.adminCardId    card id of the single admin card (must be in cards)
--    p_payload.adminToken     32-char hex token for the live admin card
--    p_payload.adminTokenTest 32-char hex token for the test-mode admin card
--    Regenerating an event always clears its previous event_controls rows.
-- ---------------------------------------------------------------------------
create or replace function public.register_cards(p_payload jsonb, p_pw text)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_event text;
  v_ek text;
  v_org text;
  rec jsonb;
  v_id text;
  v_team text;
  v_goal text;
  v_theme text;
  v_needed int;
  v_marked int;
  v_wt text;
  v_wtt text;
  v_free boolean;
  v_items jsonb;
  v_marks jsonb;
  v_ts jsonb;
  v_admin_id text;
  v_admin_tok text;
  v_admin_tok_test text;
  v_admin_found boolean := false;
  n int := 0;
begin
  if not public._admin_ok(p_pw) then
    raise exception 'bad password' using errcode = '42501';
  end if;
  if p_payload is null or octet_length(p_payload::text) > 200000 then
    raise exception 'bad payload' using errcode = '22023';
  end if;
  v_event := left(trim(p_payload->>'event'), 120);
  if v_event is null or char_length(v_event) < 1 then
    raise exception 'bad event' using errcode = '22023';
  end if;
  v_ek := public.event_key_from(v_event);
  v_org := nullif(trim(p_payload->>'orgKeyHash'), '');
  if v_org is not null and v_org !~ '^[0-9a-f]{64}$' then
    raise exception 'bad organizer hash' using errcode = '22023';
  end if;

  v_admin_id := nullif(trim(p_payload->>'adminCardId'), '');
  if v_admin_id is not null then
    v_admin_tok := lower(trim(coalesce(p_payload->>'adminToken', '')));
    v_admin_tok_test := lower(trim(coalesce(p_payload->>'adminTokenTest', '')));
    if v_admin_id !~ '^[A-Za-z0-9]{1,16}$' then
      raise exception 'bad admin card id' using errcode = '22023';
    end if;
    if v_admin_tok !~ '^[0-9a-f]{32}$' or v_admin_tok_test !~ '^[0-9a-f]{32}$' then
      raise exception 'bad admin token' using errcode = '22023';
    end if;
    select exists (
      select 1 from jsonb_array_elements(coalesce(p_payload->'cards', '[]'::jsonb)) c
       where c->>'id' = v_admin_id
    ) into v_admin_found;
    if not v_admin_found then
      raise exception 'admin card not in cards' using errcode = '22023';
    end if;
  end if;

  -- Regenerating wipes every previous card (live and test) for this event.
  delete from public.reports where event_key = v_ek and event = v_event;
  delete from public.event_controls where event_key = v_ek;

  if v_admin_id is not null then
    insert into public.event_controls (event_key, test, event, admin_card_id, admin_token_hash)
    values (v_ek, false, v_event, v_admin_id, public.sha256_hex(v_admin_tok));
    insert into public.event_controls (event_key, test, event, admin_card_id, admin_token_hash)
    values (v_ek, true, v_event, v_admin_id, public.sha256_hex(v_admin_tok_test));
  end if;

  for rec in select * from jsonb_array_elements(coalesce(p_payload->'cards', '[]'::jsonb))
  loop
    v_id := rec->>'id';
    v_team := left(trim(rec->>'team'), 40);
    v_goal := rec->>'goal';
    v_theme := substr(coalesce(rec->>'theme',''), 1, 20);
    v_needed := coalesce((rec->>'needed')::int, 25);
    v_marked := coalesce((rec->>'marked')::int, 0);
    v_wt := lower(trim(rec->>'wt'));
    v_wtt := lower(trim(rec->>'wtTest'));
    v_free := coalesce((rec->>'free')::boolean, true);
    v_items := null;
    if rec ? 'items' and jsonb_typeof(rec->'items') = 'array'
       and jsonb_array_length(rec->'items') in (24, 25) then
      v_items := rec->'items';
    end if;
    v_marks := public._default_cell_marks(v_free);
    v_ts := public._default_cell_ts(0);

    if v_id is null or v_id !~ '^[A-Za-z0-9]{1,16}$' then
      raise exception 'bad card id' using errcode = '22023';
    end if;
    if v_team is null or char_length(v_team) < 1 then
      raise exception 'bad team' using errcode = '22023';
    end if;
    if v_goal not in ('line','two','three','corners','x','plus','frame','blackout') then
      raise exception 'bad goal' using errcode = '22023';
    end if;
    if v_needed is null or v_needed < 0 or v_needed > 25
       or v_marked is null or v_marked < 0 or v_marked > 25 then
      raise exception 'bad needed' using errcode = '22023';
    end if;
    if v_wt is null or v_wt !~ '^[0-9a-f]{32}$'
       or v_wtt is null or v_wtt !~ '^[0-9a-f]{32}$'
       or v_wt = v_wtt then
      raise exception 'bad write token' using errcode = '22023';
    end if;

    insert into public.reports (
      event_key, card_id, test, event, team, goal, needed, marked,
      locked, lock_ms, updated_ms, theme, wt_hash, org_key_hash, registered_at,
      free, items, cell_marks, cell_ts, state_rev, primary_device_id,
      trivia_device_id, trivia_until_ms
    ) values (
      v_ek, v_id, false, v_event, v_team, v_goal, v_needed, v_marked,
      false, null, 0, v_theme, public.sha256_hex(v_wt), v_org, now(),
      v_free, v_items, v_marks, v_ts, 0, null, null, null
    );
    insert into public.reports (
      event_key, card_id, test, event, team, goal, needed, marked,
      locked, lock_ms, updated_ms, theme, wt_hash, org_key_hash, registered_at,
      free, items, cell_marks, cell_ts, state_rev, primary_device_id,
      trivia_device_id, trivia_until_ms
    ) values (
      v_ek, v_id, true, v_event, v_team, v_goal, v_needed, v_marked,
      false, null, 0, v_theme, public.sha256_hex(v_wtt), v_org, now(),
      v_free, v_items, v_marks, v_ts, 0, null, null, null
    );
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.register_cards(jsonb, text) from public;
grant execute on function public.register_cards(jsonb, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Wipes also remove event controls
-- ---------------------------------------------------------------------------
create or replace function public.wipe_event(p_event text, p_pw text)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_event text;
  n int;
begin
  if not public._admin_ok(p_pw) then
    raise exception 'bad password' using errcode = '42501';
  end if;
  v_event := left(trim(p_event), 120);
  if v_event is null or char_length(v_event) < 1 then
    raise exception 'bad event' using errcode = '22023';
  end if;
  delete from public.reports
   where event_key = public.event_key_from(v_event) and event = v_event;
  get diagnostics n = row_count;
  delete from public.event_controls
   where event_key = public.event_key_from(v_event) and event = v_event;
  return n;
end;
$$;
revoke all on function public.wipe_event(text, text) from public;
grant execute on function public.wipe_event(text, text) to anon, authenticated;

create or replace function public.wipe_all(p_pw text)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare n int;
begin
  if not public._admin_ok(p_pw) then
    raise exception 'bad password' using errcode = '42501';
  end if;
  delete from public.reports where true;
  get diagnostics n = row_count;
  delete from public.event_controls where true;
  return n;
end;
$$;
revoke all on function public.wipe_all(text) from public;
grant execute on function public.wipe_all(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. trigger_skip_to_finale: admin-card token gated, idempotent
-- ---------------------------------------------------------------------------
create or replace function public.trigger_skip_to_finale(
  p_event text,
  p_card_id text,
  p_test boolean,
  p_admin_token text,
  p_device_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_event text;
  v_ek text;
  v_test boolean := coalesce(p_test, false);
  v_tok text;
  r public.event_controls%rowtype;
begin
  v_event := left(trim(coalesce(p_event, '')), 120);
  v_tok := lower(trim(coalesce(p_admin_token, '')));
  if v_event = '' or p_card_id is null or p_card_id !~ '^[A-Za-z0-9]{1,16}$'
     or v_tok !~ '^[0-9a-f]{32}$' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  v_ek := public.event_key_from(v_event);

  select * into r
    from public.event_controls
   where event_key = v_ek and test = v_test
     for update;
  if not found
     or r.admin_card_id is distinct from p_card_id
     or r.admin_token_hash is distinct from public.sha256_hex(v_tok) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if r.skip_to_finale_at is not null then
    return jsonb_build_object(
      'triggered', true,
      'already_triggered', true,
      'skip_to_finale_at', r.skip_to_finale_at,
      'skip_to_finale_seq', r.skip_to_finale_seq,
      'request_id', r.event_key || ':' || (case when r.test then 'test' else 'live' end) || ':' || r.skip_to_finale_seq::text
    );
  end if;

  update public.event_controls
     set skip_to_finale_at = now(),
         skip_to_finale_seq = skip_to_finale_seq + 1,
         triggered_by_device_id = left(nullif(trim(coalesce(p_device_id, '')), ''), 80),
         updated_at = now()
   where event_key = v_ek and test = v_test
  returning * into r;

  return jsonb_build_object(
    'triggered', true,
    'already_triggered', false,
    'skip_to_finale_at', r.skip_to_finale_at,
    'skip_to_finale_seq', r.skip_to_finale_seq,
    'request_id', r.event_key || ':' || (case when r.test then 'test' else 'live' end) || ':' || r.skip_to_finale_seq::text
  );
end;
$$;
revoke all on function public.trigger_skip_to_finale(text, text, boolean, text, text) from public;
grant execute on function public.trigger_skip_to_finale(text, text, boolean, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. dj_helper_events: allow DJ_SantaBot command acknowledgements (kind = 'command_ack')
--    Keeps every existing kind and the existing time-window checks unchanged.
-- ---------------------------------------------------------------------------
alter table public.dj_helper_events drop constraint if exists dj_helper_events_kind_check;
alter table public.dj_helper_events add constraint dj_helper_events_kind_check
  check (kind = any (array['go_live','track_change','spot_start','spot_end','clip_seen','clip_played','sync_error','heartbeat','command_ack']));

drop policy if exists dj_helper_events_insert on public.dj_helper_events;
create policy dj_helper_events_insert
  on public.dj_helper_events
  for insert
  to anon, authenticated
  with check (
    received_at >= now() - interval '1 minute' and received_at <= now() + interval '1 minute'
    and at >= now() - interval '6 hours' and at <= now() + interval '6 hours'
    and kind = any (array['go_live','track_change','spot_start','spot_end','clip_seen','clip_played','sync_error','heartbeat','command_ack'])
    and event_key ~ '^[A-Za-z0-9_-]{3,64}$'
  );

commit;
