-- v6_stream_keys: per-event radio listening keys. Only SHA-256 hashes are stored.
create table public.event_stream_keys (
  event_key text not null check (event_key ~ '^[a-z0-9_-]{1,64}$'),
  test boolean not null default false,
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  primary key (event_key, test)
);
create unique index event_stream_keys_key_hash_uidx on public.event_stream_keys (key_hash);

alter table public.event_stream_keys enable row level security;
revoke all on public.event_stream_keys from public, anon, authenticated;

-- The radio launcher reads only hashes and validity. This owner-rights view
-- intentionally exposes these columns while the base table remains private.
create view public.event_stream_key_status
with (security_barrier = true, security_invoker = false) as
select event_key,
       test,
       key_hash as key_sha256,
       expires_at,
       revoked_at,
       (revoked_at is null and expires_at > now()) as active
from public.event_stream_keys;

revoke all on public.event_stream_key_status from public, anon, authenticated;
grant select on public.event_stream_key_status to anon, authenticated;

-- p_event is the event name, as in register_cards. p_event_key optionally
-- addresses an explicit event key (used for isolated dry runs).
create function public.register_stream_key(
  p_event text,
  p_test boolean,
  p_key_hash text,
  p_expires_at timestamptz,
  p_pw text,
  p_event_key text default null,
  p_test_key_hash text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_event text;
  v_ek text;
  v_test boolean := coalesce(p_test, false);
  r public.event_stream_keys%rowtype;
begin
  if not public._admin_ok(p_pw) then
    raise exception 'bad password' using errcode = '42501';
  end if;

  if p_event_key is not null then
    v_ek := trim(p_event_key);
    if v_ek !~ '^[a-z0-9_-]{1,64}$' then
      raise exception 'bad event key' using errcode = '22023';
    end if;
  else
    v_event := left(trim(p_event), 120);
    if v_event is null or char_length(v_event) < 1 then
      raise exception 'bad event' using errcode = '22023';
    end if;
    v_ek := public.event_key_from(v_event);
  end if;

  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' or char_length(p_key_hash) <> 64 then
    raise exception 'bad key hash' using errcode = '22023';
  end if;
  if p_expires_at is null or p_expires_at > now() + interval '14 days' then
    raise exception 'expires_at is required and must be within 14 days' using errcode = '22023';
  end if;

  if p_test_key_hash is not null then
    if v_test or p_test_key_hash !~ '^[0-9a-f]{64}$' or char_length(p_test_key_hash) <> 64
       or p_test_key_hash = p_key_hash then
      raise exception 'bad test key hash' using errcode = '22023';
    end if;
    insert into public.event_stream_keys as k (event_key, test, key_hash, created_at, expires_at, revoked_at)
    values (v_ek, true, p_test_key_hash, now(), p_expires_at, null)
    on conflict (event_key, test) do update
      set key_hash = excluded.key_hash,
          created_at = excluded.created_at,
          expires_at = excluded.expires_at,
          revoked_at = null;
  end if;

  insert into public.event_stream_keys as k (event_key, test, key_hash, created_at, expires_at, revoked_at)
  values (v_ek, v_test, p_key_hash, now(), p_expires_at, null)
  on conflict (event_key, test) do update
    set key_hash = excluded.key_hash,
        created_at = excluded.created_at,
        expires_at = excluded.expires_at,
        revoked_at = null
  returning * into r;

  return jsonb_build_object('ok', true, 'event_key', r.event_key, 'test', r.test, 'expires_at', r.expires_at);
end;
$$;

-- Same admin-card gate as trigger_skip_to_finale. Returns plaintext only once.
-- Rotation preserves the original expiry so it cannot extend the event.
create function public.rotate_stream_key(
  p_event text,
  p_card_id text,
  p_test boolean,
  p_admin_token text
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_event text;
  v_ek text;
  v_test boolean := coalesce(p_test, false);
  v_tok text;
  c public.event_controls%rowtype;
  k public.event_stream_keys%rowtype;
  v_key text;
  v_exp timestamptz;
begin
  v_event := left(trim(coalesce(p_event, '')), 120);
  v_tok := lower(trim(coalesce(p_admin_token, '')));
  if v_event = '' or p_card_id is null or p_card_id !~ '^[A-Za-z0-9]{1,16}$'
     or v_tok !~ '^[0-9a-f]{32}$' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  v_ek := public.event_key_from(v_event);

  select * into c
    from public.event_controls
   where event_key = v_ek and test = v_test
     for update;
  if not found
     or c.admin_card_id is distinct from p_card_id
     or c.admin_token_hash is distinct from public.sha256_hex(v_tok) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select * into k from public.event_stream_keys
   where event_key = v_ek and test = v_test
   for update;
  if found then
    v_exp := k.expires_at;
  else
    v_exp := now() + interval '6 hours';
  end if;

  v_key := encode(extensions.gen_random_bytes(16), 'hex');

  insert into public.event_stream_keys as s (event_key, test, key_hash, created_at, expires_at, revoked_at)
  values (v_ek, v_test, public.sha256_hex(v_key), now(), v_exp, null)
  on conflict (event_key, test) do update
    set key_hash = excluded.key_hash,
        created_at = excluded.created_at,
        expires_at = excluded.expires_at,
        revoked_at = null;
  return jsonb_build_object('key', v_key, 'expires_at', v_exp);
end;
$$;

create function public.validate_stream_key(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  r public.event_stream_keys%rowtype;
  v_reason text;
begin
  if p_key is null or char_length(p_key) <> 32 or p_key !~ '^[0-9a-f]{32}$' then
    return jsonb_build_object('valid', false, 'event_key', null, 'test', null, 'expires_at', null, 'reason', 'malformed');
  end if;

  select * into r from public.event_stream_keys
   where key_hash = public.sha256_hex(p_key);
  if not found then
    return jsonb_build_object('valid', false, 'event_key', null, 'test', null, 'expires_at', null, 'reason', 'unknown');
  end if;

  if r.revoked_at is not null then
    v_reason := 'revoked';
  elsif r.expires_at <= now() then
    v_reason := 'expired';
  else
    v_reason := 'ok';
  end if;
  return jsonb_build_object(
    'valid', v_reason = 'ok',
    'event_key', r.event_key,
    'test', r.test,
    'expires_at', r.expires_at,
    'reason', v_reason
  );
exception when others then
  return jsonb_build_object('valid', false, 'event_key', null, 'test', null, 'expires_at', null, 'reason', 'malformed');
end;
$$;

revoke all on function public.register_stream_key(text, boolean, text, timestamptz, text, text, text) from public, anon, authenticated;
revoke all on function public.rotate_stream_key(text, text, boolean, text) from public, anon, authenticated;
revoke all on function public.validate_stream_key(text) from public, anon, authenticated;
grant execute on function public.register_stream_key(text, boolean, text, timestamptz, text, text, text) to anon, authenticated;
grant execute on function public.rotate_stream_key(text, text, boolean, text) to anon, authenticated;
grant execute on function public.validate_stream_key(text) to anon, authenticated;

notify pgrst, 'reload schema';
