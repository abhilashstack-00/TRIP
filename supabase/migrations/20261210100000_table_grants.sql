-- Table access for signed-in people.
--
-- New hosted Supabase projects no longer give the anon and authenticated roles access to tables
-- in the public schema by default (the local stack still does). Without these grants every query
-- from the app is refused, and the sign-in screen waits forever for the person's profile.
--
-- Each grant matches the row level security policies in the core schema: the policies still decide
-- which rows a person can touch. Signed-out visitors (anon) get no table access at all. Trips and
-- memberships are created only through create_trip() and join_trip(), which run as the owner.

grant select, update on public.profiles to authenticated;
grant select, insert on public.places to authenticated;
grant select, update, delete on public.trips to authenticated;
grant select, delete on public.trip_members to authenticated;
grant select, insert, update, delete on public.trip_places to authenticated;
grant select, insert, update, delete on public.votes to authenticated;
grant select, insert on public.messages to authenticated;

-- Server-side admin tools (never shipped to the browser) keep full access.
grant all on all tables in schema public to service_role;
