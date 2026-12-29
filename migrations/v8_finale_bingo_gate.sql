-- v8_finale_bingo_gate: additive. Appends bingo_count and skip_finale_ack to
-- event_control_status, preserving every existing column and its order.
-- Skip to Finale is allowed only after three locked-in bingos for the same event and mode.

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
        END AS start_request_id,
    (SELECT count(DISTINCT b.card_id)::integer
       FROM public.reports b
      WHERE b.event_key = COALESCE(c.event_key, n.event_key)
        AND b.test = COALESCE(c.test, n.test)
        AND b.event = COALESCE(c.event, n.event, n.event_key)
        AND b.locked IS TRUE) AS bingo_count,
    CASE WHEN c.skip_to_finale_at IS NULL THEN NULL::text ELSE
      (SELECT lower(split_part(d.detail, ' ', 2))
         FROM public.dj_helper_events d
        WHERE d.kind = 'command_ack' AND d.slot = 'skip_finale'
          AND split_part(d.detail, ' ', 1) = 'id=' || c.event_key || ':' ||
              (CASE WHEN c.test THEN 'test' ELSE 'live' END) || ':' || c.skip_to_finale_seq::text
          AND d.received_at >= c.skip_to_finale_at - interval '1 minute'
        ORDER BY d.id DESC LIMIT 1)
    END AS skip_finale_ack
   FROM event_controls c
     FULL JOIN event_now_playing n ON n.event_key = c.event_key AND n.test = c.test;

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

  if not public._game_started(v_ek, v_test) then
    raise exception 'game_not_started: Skip to Finale unlocks after the 3rd bingo (awards).' using errcode = 'P0001';
  end if;
  if (select count(distinct b.card_id)
        from public.reports b
       where b.event_key = v_ek and b.test = v_test and b.event = r.event
         and b.locked is true) < 3 then
    raise exception 'finale_requires_3_bingos: Skip to Finale unlocks after the 3rd bingo (awards).' using errcode = 'P0001';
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
notify pgrst, 'reload schema';
