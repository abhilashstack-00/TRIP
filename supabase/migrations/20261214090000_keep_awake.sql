-- A harmless call the daily keep-awake job can make without signing in.
--
-- Supabase's free plan pauses a project after about a week with no activity. A Vercel cron job
-- (vercel.json) calls /api/keep-awake once a day, which runs this, so a group that goes quiet for a
-- while still finds the site working. It reads no table and returns only the time.

create function public.keep_awake()
returns timestamptz
language sql stable security invoker set search_path = ''
as $$ select now() $$;

revoke execute on function public.keep_awake() from public;
grant execute on function public.keep_awake() to anon, authenticated;
