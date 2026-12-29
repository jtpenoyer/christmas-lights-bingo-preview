-- v7_starting_gun: additive Starting Gun for Card Manager v0.2.
-- Existing event_controls rows get start_gate_enabled=false, so events created
-- before this feature behave as already started. Only the organizer registration
-- flow (register_cards with "startGate": true and an admin card) opts an event in.

alter table public.event_controls
  add column if not exists start_gate_enabled boolean not null default false,
  add column if not exists game_started_at timestamptz,
  add column if not exists start_seq bigint not null default 0,
  add column if not exists game_started_by_device_id text;

-- Registration-time snapshot of each card's contents (kept separate from
-- reports.items, which sync_card may swap during play).
alter table public.reports
  add column if not exists card_contents jsonb;

-- True unless the event is gated and the host has not pressed Start.
create or replace function public._game_started(p_ek text, p_test boolean)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce((
    select (not c.start_gate_enabled) or c.game_started_at is not null
      from public.event_controls c
     where c.event_key = p_ek and c.test = coalesce(p_test, false)
  ), true);
$$;
revoke all on function public._game_started(text, boolean) from public, anon, authenticated;

-- Keep the FULL OUTER JOIN with event_now_playing and every existing column in
-- order; append the start columns at the end.
create or replace view public.event_control_status as
 SELECT COALESCE(c.event_key, n.event_key) AS event_key,
    COALESCE(c.test, n.test) AS test,
    COALESCE(c.event, n.event, n.event_key) AS event,
    c.skip_to_finale_at IS NOT NULL AS skip_to_finale,
        CASE
            WHEN c.skip_to_finale_at IS NULL THEN NULL::text
            ELSE (((c.event_key || ':'::text) ||
            CASE
                WHEN c.test THEN 'test'::text
                ELSE 'live'::text
            END) || ':'::text) || c.skip_to_finale_seq::text
        END AS request_id,
    c.skip_to_finale_at AS triggered_at,
    c.skip_to_finale_at,
    COALESCE(c.skip_to_finale_seq, 0::bigint) AS skip_to_finale_seq,
    GREATEST(c.updated_at, n.now_playing_updated_at) AS updated_at,
    COALESCE(n.now_playing_title, c.now_playing_title) AS now_playing_title,
    COALESCE(n.now_playing_artist, c.now_playing_artist) AS now_playing_artist,
    COALESCE(n.now_playing_kind, c.now_playing_kind) AS now_playing_kind,
    COALESCE(n.now_playing_updated_at, c.now_playing_updated_at) AS now_playing_updated_at,
    COALESCE(c.start_gate_enabled, false) AS start_gate_enabled,
    (NOT COALESCE(c.start_gate_enabled, false) OR c.game_started_at IS NOT NULL) AS game_started,
    c.game_started_at,
    COALESCE(c.start_seq, 0::bigint) AS start_seq,
        CASE
            WHEN c.game_started_at IS NULL THEN NULL::text
            ELSE (((c.event_key || ':'::text) ||
            CASE
                WHEN c.test THEN 'test'::text
                ELSE 'live'::text
            END) || ':start:'::text) || c.start_seq::text
        END AS start_request_id
   FROM event_controls c
     FULL JOIN event_now_playing n ON n.event_key = c.event_key AND n.test = c.test;

-- Host "Start the Game": same admin-token gate as trigger_skip_to_finale.
create or replace function public.trigger_game_start(p_event text, p_card_id text, p_test boolean, p_admin_token text, p_device_id text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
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

  if (not r.start_gate_enabled) or r.game_started_at is not null then
    return jsonb_build_object(
      'started', true,
      'already_started', true,
      'game_started_at', r.game_started_at,
      'start_seq', r.start_seq,
      'start_request_id', case when r.game_started_at is null then null
        else r.event_key || ':' || (case when r.test then 'test' else 'live' end) || ':start:' || r.start_seq::text end
    );
  end if;

  update public.event_controls
     set game_started_at = now(),
         start_seq = start_seq + 1,
         game_started_by_device_id = left(nullif(trim(coalesce(p_device_id, '')), ''), 80),
         updated_at = now()
   where event_key = v_ek and test = v_test
  returning * into r;

  return jsonb_build_object(
    'started', true,
    'already_started', false,
    'game_started_at', r.game_started_at,
    'start_seq', r.start_seq,
    'start_request_id', r.event_key || ':' || (case when r.test then 'test' else 'live' end) || ':start:' || r.start_seq::text
  );
end;
$$;
revoke all on function public.trigger_game_start(text, text, boolean, text, text) from public;
grant execute on function public.trigger_game_start(text, text, boolean, text, text) to anon, authenticated;

-- Card contents, gated by the card's write token (same proof as read_card_state).
create or replace function public.get_card_contents(p_event text, p_card_id text, p_test boolean, wt text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
declare
  v_event text;
  v_ek text;
  v_test boolean := coalesce(p_test, false);
  existing public.reports%rowtype;
  v_started boolean;
begin
  if wt is null or wt !~ '^[0-9a-f]{32}$' then
    raise exception 'bad write token' using errcode = '42501';
  end if;
  if p_card_id is null or p_card_id !~ '^[A-Za-z0-9]{1,16}$' then
    raise exception 'bad card id' using errcode = '22023';
  end if;
  v_event := left(trim(p_event), 120);
  if v_event is null or char_length(v_event) < 1 then
    raise exception 'bad event' using errcode = '22023';
  end if;
  v_ek := public.event_key_from(v_event);
  select * into existing from public.reports
   where event_key = v_ek and card_id = p_card_id and test = v_test;
  if not found then
    raise exception 'not registered' using errcode = '42501';
  end if;
  if existing.wt_hash is distinct from public.sha256_hex(wt) then
    raise exception 'not your card' using errcode = '42501';
  end if;
  v_started := public._game_started(v_ek, v_test);
  if not v_started then
    return jsonb_build_object('started', false);
  end if;
  return jsonb_build_object(
    'started', true,
    'card_id', existing.card_id,
    'free', existing.free,
    'items', coalesce(existing.card_contents, existing.items)
  );
end;
$$;
revoke all on function public.get_card_contents(text, text, boolean, text) from public;
grant execute on function public.get_card_contents(text, text, boolean, text) to anon, authenticated;

-- Defense in depth for every write path into reports (RPCs and any direct
-- table write): before the start, a gated event's card rows cannot change
-- marks, cell state, progress, lock-in, items or trivia. Registration inserts
-- new rows, which stay allowed.
create or replace function public.reports_start_gate_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if (new.cell_marks is distinct from old.cell_marks
      or new.cell_ts is distinct from old.cell_ts
      or new.marked is distinct from old.marked
      or new.needed is distinct from old.needed
      or new.locked is distinct from old.locked
      or new.lock_ms is distinct from old.lock_ms
      or new.items is distinct from old.items
      or new.trivia_device_id is distinct from old.trivia_device_id
      or new.trivia_until_ms is distinct from old.trivia_until_ms)
     and not public._game_started(old.event_key, old.test) then
    raise exception 'game_not_started' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.reports_start_gate_guard() from public, anon, authenticated;
drop trigger if exists reports_start_gate_guard on public.reports;
create trigger reports_start_gate_guard
  before update on public.reports
  for each row execute function public.reports_start_gate_guard();

-- sync_card: unchanged except the starting-gun check after token validation.
create or replace function public.sync_card(payload jsonb, wt text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  v_id text;
  v_test boolean;
  v_event text;
  v_ek text;
  v_team text;
  v_goal text;
  v_theme text;
  v_locked boolean;
  v_lock_ms bigint;
  v_updated bigint;
  v_device text;
  v_primary text;
  v_trivia_dev text;
  v_trivia_until bigint;
  v_items jsonb;
  v_inc_marks jsonb;
  v_inc_ts jsonb;
  v_cur_marks jsonb;
  v_cur_ts jsonb;
  v_merged_marks jsonb := '[]'::jsonb;
  v_merged_ts jsonb := '[]'::jsonb;
  v_cm boolean;
  v_ct bigint;
  v_im boolean;
  v_it bigint;
  v_marked smallint;
  v_needed smallint;
  v_now_ms bigint;
  v_hash text;
  existing public.reports%ROWTYPE;
  updated_row public.reports%ROWTYPE;
  i int;
begin
  if wt is null or wt !~ '^[0-9a-f]{32}$' then
    raise exception 'bad write token' using errcode = '42501';
  end if;
  if payload is null or octet_length(payload::text) > 12000 then
    raise exception 'bad payload' using errcode = '22023';
  end if;

  v_id := payload->>'id';
  v_test := coalesce((payload->>'test')::boolean, false);
  v_event := left(trim(payload->>'event'), 120);
  v_team := left(trim(payload->>'team'), 40);
  v_goal := payload->>'goal';
  v_locked := coalesce((payload->>'locked')::boolean, false);
  v_lock_ms := public._sec_ms(nullif(payload->>'lockMs','')::bigint);
  v_now_ms := (extract(epoch from now())*1000)::bigint;
  v_updated := public._sec_ms(coalesce(nullif(payload->>'updatedMs','')::bigint, v_now_ms));
  v_theme := substr(coalesce(payload->>'theme',''), 1, 20);
  v_device := nullif(trim(payload->>'deviceId'), '');

  if v_id is null or v_id !~ '^[A-Za-z0-9]{1,16}$' then
    raise exception 'bad card id' using errcode = '22023';
  end if;
  if v_event is null or char_length(v_event) < 1 then
    raise exception 'bad event' using errcode = '22023';
  end if;
  if v_team is not null and (char_length(v_team) < 1 or char_length(v_team) > 40) then
    raise exception 'bad team' using errcode = '22023';
  end if;
  if v_goal is not null and v_goal not in ('line','two','three','corners','x','plus','frame','blackout') then
    raise exception 'bad goal' using errcode = '22023';
  end if;
  if v_device is not null and v_device !~ '^[A-Za-z0-9_-]{4,64}$' then
    raise exception 'bad device id' using errcode = '22023';
  end if;

  v_ek := public.event_key_from(v_event);
  select * into existing from public.reports
   where event_key = v_ek and card_id = v_id and test = v_test
   for update;
  if not found then
    raise exception 'not registered' using errcode = '42501';
  end if;

  v_hash := public.sha256_hex(wt);
  if existing.wt_hash is distinct from v_hash then
    raise exception 'not your card' using errcode = '42501';
  end if;

  -- Starting gun: no marks, progress, trivia or lock-in before the host starts.
  if not public._game_started(v_ek, v_test) then
    raise exception 'game_not_started' using errcode = 'P0001';
  end if;

  -- Rate limit: max 16 writes per 10 seconds per card (supports multi-device play + trivia/lock).
  if existing.write_window_start is not null
     and v_now_ms - existing.write_window_start < 10000 then
    if existing.writes_in_window >= 16 then
      raise exception 'rate limited' using errcode = 'PT429';
    end if;
  end if;

  if existing.locked then
    update public.reports set
      received_at = now(),
      write_window_start = case
        when existing.write_window_start is null or v_now_ms - existing.write_window_start >= 10000
        then v_now_ms else existing.write_window_start end,
      writes_in_window = case
        when existing.write_window_start is null or v_now_ms - existing.write_window_start >= 10000
        then 1 else existing.writes_in_window + 1 end
    where event_key = v_ek and card_id = v_id and test = v_test;
    return public._card_state_json(existing, v_now_ms);
  end if;

  v_primary := existing.primary_device_id;
  if v_primary is null and v_device is not null then
    v_primary := v_device;
  end if;

  if v_locked and (v_device is null or v_device is distinct from v_primary) then
    raise exception 'not primary device' using errcode = '42501';
  end if;
  if (payload ? 'triviaActive' and (payload->>'triviaActive')::boolean = true)
     and (v_device is null or v_device is distinct from v_primary) then
    raise exception 'not primary device' using errcode = '42501';
  end if;

  v_items := existing.items;
  if payload ? 'items' and jsonb_typeof(payload->'items') = 'array'
     and jsonb_array_length(payload->'items') in (24, 25) then
    if existing.items is null then
      v_items := payload->'items';
    elsif payload->'items' is distinct from existing.items then
      if v_device is null or v_device is distinct from v_primary then
        raise exception 'not primary device' using errcode = '42501';
      end if;
      v_items := payload->'items';
    end if;
  end if;

  if v_locked then
    if v_lock_ms is null or v_lock_ms <= 0 then
      raise exception 'bad lock time' using errcode = '22023';
    end if;
    if v_lock_ms < 1577836800000 or v_lock_ms > v_now_ms + 3600000 then
      raise exception 'bad lock time' using errcode = '22023';
    end if;
    if existing.registered_at is not null
       and v_lock_ms < (extract(epoch from existing.registered_at)*1000)::bigint - 300000 then
      raise exception 'bad lock time' using errcode = '22023';
    end if;
  else
    v_lock_ms := null;
  end if;

  v_cur_marks := case when jsonb_typeof(existing.cell_marks) = 'array' and jsonb_array_length(existing.cell_marks) = 25
                      then existing.cell_marks else public._default_cell_marks(existing.free) end;
  v_cur_ts := case when jsonb_typeof(existing.cell_ts) = 'array' and jsonb_array_length(existing.cell_ts) = 25
                   then existing.cell_ts else public._default_cell_ts(0) end;
  v_inc_marks := case when payload ? 'cellMarks' and jsonb_typeof(payload->'cellMarks') = 'array' and jsonb_array_length(payload->'cellMarks') = 25
                      then payload->'cellMarks' else null end;
  v_inc_ts := case when payload ? 'cellTs' and jsonb_typeof(payload->'cellTs') = 'array' and jsonb_array_length(payload->'cellTs') = 25
                   then payload->'cellTs' else null end;

  for i in 0..24 loop
    v_cm := coalesce((v_cur_marks->>i)::boolean, false);
    v_ct := coalesce((v_cur_ts->>i)::bigint, 0);
    if v_inc_marks is not null and v_inc_ts is not null then
      v_im := coalesce((v_inc_marks->>i)::boolean, false);
      v_it := greatest(0, coalesce((v_inc_ts->>i)::bigint, 0));
      if existing.free and i = 12 then
        v_cm := true;
        v_ct := greatest(v_ct, v_it);
      elsif v_it > v_ct or (v_it = v_ct and v_im and not v_cm) then
        v_cm := v_im;
        v_ct := v_it;
      end if;
    elsif existing.free and i = 12 then
      v_cm := true;
    end if;
    v_merged_marks := v_merged_marks || to_jsonb(v_cm);
    v_merged_ts := v_merged_ts || to_jsonb(v_ct);
  end loop;

  select out_marked, out_needed into v_marked, v_needed
    from public._compute_progress(existing.goal, v_merged_marks);

  v_trivia_dev := existing.trivia_device_id;
  v_trivia_until := existing.trivia_until_ms;
  if v_trivia_until is not null and v_trivia_until <= v_now_ms then
    v_trivia_dev := null;
    v_trivia_until := null;
  end if;
  if v_locked then
    v_trivia_dev := null;
    v_trivia_until := null;
  elsif payload ? 'triviaActive' and v_device = v_primary then
    if coalesce((payload->>'triviaActive')::boolean, false) then
      v_trivia_dev := v_device;
      v_trivia_until := coalesce(
        least(v_now_ms + 20000, greatest(v_now_ms, nullif(payload->>'triviaUntilMs','')::bigint)),
        v_now_ms + 16000
      );
    else
      v_trivia_dev := null;
      v_trivia_until := null;
    end if;
  end if;

  update public.reports set
    team = coalesce(v_team, existing.team),
    theme = case when v_theme <> '' then v_theme else existing.theme end,
    cell_marks = v_merged_marks,
    cell_ts = v_merged_ts,
    items = v_items,
    marked = v_marked,
    needed = v_needed,
    locked = v_locked,
    lock_ms = v_lock_ms,
    updated_ms = greatest(coalesce(existing.updated_ms, 0), coalesce(v_updated, v_now_ms)),
    state_rev = existing.state_rev + 1,
    primary_device_id = v_primary,
    trivia_device_id = v_trivia_dev,
    trivia_until_ms = v_trivia_until,
    received_at = now(),
    write_window_start = case
      when existing.write_window_start is null or v_now_ms - existing.write_window_start >= 10000
      then v_now_ms else existing.write_window_start end,
    writes_in_window = case
      when existing.write_window_start is null or v_now_ms - existing.write_window_start >= 10000
      then 1 else existing.writes_in_window + 1 end
  where event_key = v_ek and card_id = v_id and test = v_test
  returning * into updated_row;

  return public._card_state_json(updated_row, v_now_ms);
end;
$function$;

-- report_card: unchanged except the starting-gun check after token validation.
create or replace function public.report_card(payload jsonb, wt text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  v_id text;
  v_test boolean;
  v_event text;
  v_ek text;
  v_goal text;
  v_needed int;
  v_marked int;
  v_locked boolean;
  v_lock_ms bigint;
  v_updated bigint;
  v_theme text;
  v_team text;
  v_now_ms bigint;
  existing public.reports%ROWTYPE;
  v_hash text;
begin
  if wt is null or wt !~ '^[0-9a-f]{32}$' then
    raise exception 'bad write token' using errcode = '42501';
  end if;
  if payload is null or octet_length(payload::text) > 2000 then
    raise exception 'bad payload' using errcode = '22023';
  end if;
  if payload ? 'items' or payload ? 'marks' or payload ? 'question'
     or payload ? 'q' or payload ? 'trivia' then
    raise exception 'forbidden field' using errcode = '22023';
  end if;

  v_id := payload->>'id';
  v_test := coalesce((payload->>'test')::boolean, false);
  v_event := left(trim(payload->>'event'), 120);
  v_team := left(trim(payload->>'team'), 40);
  v_goal := payload->>'goal';
  v_needed := (payload->>'needed')::int;
  v_marked := (payload->>'marked')::int;
  v_locked := coalesce((payload->>'locked')::boolean, false);
  v_lock_ms := public._sec_ms(nullif(payload->>'lockMs','')::bigint);
  v_updated := public._sec_ms(coalesce(nullif(payload->>'updatedMs','')::bigint, (extract(epoch from now())*1000)::bigint));
  v_theme := substr(coalesce(payload->>'theme',''), 1, 20);
  v_now_ms := (extract(epoch from now())*1000)::bigint;

  if v_id is null or v_id !~ '^[A-Za-z0-9]{1,16}$' then
    raise exception 'bad card id' using errcode = '22023';
  end if;
  if v_team is null or char_length(v_team) < 1 or char_length(v_team) > 40 then
    raise exception 'bad team' using errcode = '22023';
  end if;
  if v_event is null or char_length(v_event) < 1 or char_length(v_event) > 120 then
    raise exception 'bad event' using errcode = '22023';
  end if;
  if v_goal not in ('line','two','three','corners','x','plus','frame','blackout') then
    raise exception 'bad goal' using errcode = '22023';
  end if;
  if v_needed is null or v_needed < 0 or v_needed > 25 then
    raise exception 'bad needed' using errcode = '22023';
  end if;
  if v_marked is null or v_marked < 0 or v_marked > 25 then
    raise exception 'bad marked' using errcode = '22023';
  end if;

  if v_locked then
    if v_lock_ms is null or v_lock_ms <= 0 then
      raise exception 'bad lock time' using errcode = '22023';
    end if;
    if v_lock_ms < 1577836800000 or v_lock_ms > v_now_ms + 3600000 then
      raise exception 'bad lock time' using errcode = '22023';
    end if;
  else
    v_lock_ms := null;
  end if;

  v_ek := public.event_key_from(v_event);
  select * into existing from public.reports
   where event_key = v_ek and card_id = v_id and test = v_test;
  if not found then
    raise exception 'not registered' using errcode = '42501';
  end if;

  v_hash := public.sha256_hex(wt);
  if existing.wt_hash is distinct from v_hash then
    raise exception 'not your card' using errcode = '42501';
  end if;

  -- Starting gun: progress reports and lock-ins are rejected before the start.
  if not public._game_started(v_ek, v_test) then
    raise exception 'game_not_started' using errcode = 'P0001';
  end if;

  if existing.write_window_start is not null
     and v_now_ms - existing.write_window_start < 10000 then
    if existing.writes_in_window >= 8 then
      raise exception 'rate limited' using errcode = 'PT429';
    end if;
  end if;

  if existing.locked then
    if not v_locked then
      raise exception 'card is locked: already locked' using errcode = 'PT409';
    end if;
    if existing.lock_ms is distinct from v_lock_ms then
      raise exception 'card is locked: lock time is fixed' using errcode = 'PT409';
    end if;
    if existing.team is distinct from v_team
       or existing.goal is distinct from v_goal
       or existing.needed is distinct from v_needed
       or existing.marked is distinct from v_marked then
      raise exception 'card is locked: score and team are frozen' using errcode = 'PT409';
    end if;
    update public.reports set
      received_at = now(),
      write_window_start = case
        when existing.write_window_start is null or v_now_ms - existing.write_window_start >= 10000
        then v_now_ms else existing.write_window_start end,
      writes_in_window = case
        when existing.write_window_start is null or v_now_ms - existing.write_window_start >= 10000
        then 1 else existing.writes_in_window + 1 end
    where event_key = v_ek and card_id = v_id and test = v_test;
    return;
  end if;

  if v_locked and existing.registered_at is not null
     and v_lock_ms < (extract(epoch from existing.registered_at)*1000)::bigint - 300000 then
    raise exception 'bad lock time' using errcode = '22023';
  end if;

  if v_updated is null or v_updated < coalesce(existing.updated_ms, 0) then
    raise exception 'updated_ms not monotonic' using errcode = '22023';
  end if;

  update public.reports set
    team = v_team,
    goal = v_goal,
    needed = v_needed,
    marked = v_marked,
    locked = v_locked,
    lock_ms = v_lock_ms,
    updated_ms = v_updated,
    theme = v_theme,
    received_at = now(),
    write_window_start = case
      when existing.write_window_start is null or v_now_ms - existing.write_window_start >= 10000
      then v_now_ms else existing.write_window_start end,
    writes_in_window = case
      when existing.write_window_start is null or v_now_ms - existing.write_window_start >= 10000
      then 1 else existing.writes_in_window + 1 end
  where event_key = v_ek and card_id = v_id and test = v_test;
end;
$function$;

-- reset_card: organizer reset rewrites marks, so it is also blocked before the start.
create or replace function public.reset_card(p_payload jsonb, p_org_key text DEFAULT NULL::text, p_pw text DEFAULT NULL::text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  v_id text;
  v_test boolean;
  v_event text;
  v_ek text;
  v_now_ms bigint;
  v_marks jsonb;
  v_marked smallint;
  v_needed smallint;
  existing public.reports%ROWTYPE;
  admin_ok boolean := false;
begin
  v_id := p_payload->>'id';
  v_test := coalesce((p_payload->>'test')::boolean, false);
  v_event := left(trim(p_payload->>'event'), 120);
  if v_id is null or v_id !~ '^[A-Za-z0-9]{1,16}$' then
    raise exception 'bad card id' using errcode = '22023';
  end if;
  if v_event is null or char_length(v_event) < 1 then
    raise exception 'bad event' using errcode = '22023';
  end if;
  v_ek := public.event_key_from(v_event);
  select * into existing from public.reports
   where event_key = v_ek and card_id = v_id and test = v_test;
  if not found then
    raise exception 'not registered' using errcode = '42501';
  end if;
  if p_pw is not null and p_pw <> '' then
    admin_ok := public._admin_ok(p_pw);
  end if;
  if not admin_ok then
    if existing.org_key_hash is null
       or p_org_key is null
       or public.sha256_hex(p_org_key) is distinct from existing.org_key_hash then
      perform pg_sleep(0.25);
      raise exception 'bad organizer code' using errcode = '42501';
    end if;
  end if;
  if not public._game_started(v_ek, v_test) then
    raise exception 'game_not_started' using errcode = 'P0001';
  end if;
  v_now_ms := (extract(epoch from now())*1000)::bigint;
  v_marks := public._default_cell_marks(existing.free);
  select out_marked, out_needed into v_marked, v_needed
    from public._compute_progress(existing.goal, v_marks);
  update public.reports
     set locked = false,
         lock_ms = null,
         cell_marks = v_marks,
         cell_ts = public._default_cell_ts(v_now_ms),
         marked = v_marked,
         needed = v_needed,
         trivia_device_id = null,
         trivia_until_ms = null,
         state_rev = existing.state_rev + 1,
         received_at = now()
   where event_key = v_ek and card_id = v_id and test = v_test;
end;
$function$;

-- register_cards: same signature. New optional payload field "startGate"
-- (boolean). When true and an admin card is registered, the new event_controls
-- rows are gated (start_gate_enabled=true, game_started_at=null). Each card's
-- registered items are snapshotted into reports.card_contents.
create or replace function public.register_cards(p_payload jsonb, p_pw text)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'extensions', 'pg_temp'
as $function$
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
  v_gate boolean := false;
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
  if p_payload ? 'startGate' and jsonb_typeof(p_payload->'startGate') = 'boolean' then
    v_gate := (p_payload->>'startGate')::boolean;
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

  delete from public.reports where event_key = v_ek and event = v_event;
  delete from public.event_controls where event_key = v_ek;

  if v_admin_id is not null then
    insert into public.event_controls (event_key, test, event, admin_card_id, admin_token_hash, start_gate_enabled, game_started_at)
    values (v_ek, false, v_event, v_admin_id, public.sha256_hex(v_admin_tok), v_gate, null);
    insert into public.event_controls (event_key, test, event, admin_card_id, admin_token_hash, start_gate_enabled, game_started_at)
    values (v_ek, true, v_event, v_admin_id, public.sha256_hex(v_admin_tok_test), v_gate, null);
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
      trivia_device_id, trivia_until_ms, card_contents
    ) values (
      v_ek, v_id, false, v_event, v_team, v_goal, v_needed, v_marked,
      false, null, 0, v_theme, public.sha256_hex(v_wt), v_org, now(),
      v_free, v_items, v_marks, v_ts, 0, null, null, null, v_items
    );
    insert into public.reports (
      event_key, card_id, test, event, team, goal, needed, marked,
      locked, lock_ms, updated_ms, theme, wt_hash, org_key_hash, registered_at,
      free, items, cell_marks, cell_ts, state_rev, primary_device_id,
      trivia_device_id, trivia_until_ms, card_contents
    ) values (
      v_ek, v_id, true, v_event, v_team, v_goal, v_needed, v_marked,
      false, null, 0, v_theme, public.sha256_hex(v_wtt), v_org, now(),
      v_free, v_items, v_marks, v_ts, 0, null, null, null, v_items
    );
    n := n + 1;
  end loop;
  return n;
end;
$function$;

notify pgrst, 'reload schema';
