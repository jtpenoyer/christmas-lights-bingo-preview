-- v6b: radio key rotation is organizer setup only, through register_stream_key.
-- Retain the previous function, but disable the admin-token path for clients.
REVOKE EXECUTE ON FUNCTION public.rotate_stream_key(text,text,boolean,text) FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
