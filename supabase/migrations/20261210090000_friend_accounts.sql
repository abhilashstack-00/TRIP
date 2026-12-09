-- KK Squad runs for one group of friends: five accounts named 1 to 5, each signing in with a PIN.
--
-- Behind the scenes this is Supabase email + password sign-in. Friend N is friendN@kksquad.example
-- (a reserved domain, so no email ever goes anywhere), and the password is "kksquad-pin-" plus the PIN,
-- which is what the sign-in screen sends when someone types their PIN. Signups are switched off, so
-- these five are the only accounts.
--
-- The starting PIN is 1234 for everyone. To give friend 3 a new PIN, run this in the SQL editor:
--   update auth.users set encrypted_password = extensions.crypt('kksquad-pin-' || '<new PIN>', extensions.gen_salt('bf'))
--   where email = 'friend3@kksquad.example';

do $$
declare
  n int;
  uid uuid;
  mail text;
begin
  for n in 1..5 loop
    mail := 'friend' || n || '@kksquad.example';
    select id into uid from auth.users where email = mail;

    if uid is null then
      uid := gen_random_uuid();
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at
      ) values (
        '00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', mail,
        extensions.crypt('kksquad-pin-1234', extensions.gen_salt('bf')), now(),
        '', '', '', '',
        '{"provider": "email", "providers": ["email"]}', '{}', now(), now()
      );
      insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (uid::text, uid, jsonb_build_object('sub', uid::text, 'email', mail, 'email_verified', true), 'email', now(), now(), now());
    end if;

    -- The new-user trigger has made the profile; the name is just the friend's number.
    insert into public.profiles (id, name) values (uid, n::text)
    on conflict (id) do update set name = excluded.name;
  end loop;
end $$;
