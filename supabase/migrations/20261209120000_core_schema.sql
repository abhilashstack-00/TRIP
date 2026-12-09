-- KK Squad core schema: profiles, places, trip rooms, members, trip places, votes and chat.
-- Everything is protected by row level security: you only see trips you are a member of.

----------------------------------------------------------------------
-- Tables
----------------------------------------------------------------------

-- One row per signed-in person. The phone number stays in auth.users and is never exposed here.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text check (char_length(name) between 1 and 40),
  avatar_url text,
  home_city text check (char_length(home_city) <= 60),
  created_at timestamptz not null default now()
);

-- Places are shared across trips, so a gem found by one group helps the next.
create table public.places (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  type text not null default 'Place' check (char_length(type) <= 30),
  state text,
  district text,
  lat double precision not null,
  lng double precision not null,
  aliases text[] not null default '{}',
  osm_id text unique,
  google_place_id text unique,
  hype_score int check (hype_score between 0 and 100),
  crowd_level text check (crowd_level in ('Quiet', 'Medium', 'Busy')),
  avg_entry_inr int not null default 0 check (avg_entry_inr >= 0),
  avg_stay_inr int check (avg_stay_inr >= 0),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Coarse guard only: a box around India. The real check is the geocoder's country filter.
  constraint places_in_india_box check (lat between 6.4 and 37.2 and lng between 68.0 and 97.5)
);
create index places_name_idx on public.places (lower(name));

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  main_place_id uuid not null references public.places (id),
  start_date date,
  end_date date,
  budget_cap_inr int check (budget_cap_inr between 500 and 1000000),
  start_city text check (char_length(start_city) <= 60),
  status text not null default 'planning' check (status in ('planning', 'locked', 'done')),
  invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  constraint trips_dates_in_order check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.trip_members (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
create index trip_members_user_idx on public.trip_members (user_id);

-- A place inside one trip.
create table public.trip_places (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  place_id uuid not null references public.places (id),
  added_by uuid not null default auth.uid() references auth.users (id),
  source text not null default 'name' check (source in ('name', 'reel', 'text', 'gem')),
  source_url text,
  note text check (char_length(note) <= 280),
  day_no int check (day_no between 1 and 30),
  status text not null default 'suggested' check (status in ('suggested', 'shortlisted', 'dropped')),
  created_at timestamptz not null default now(),
  unique (trip_id, place_id)
);

-- One vote per member per place. trip_id is copied from the trip place by a trigger
-- so realtime subscriptions can filter by trip.
create table public.votes (
  trip_place_id uuid not null references public.trip_places (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  trip_id uuid not null references public.trips (id) on delete cascade,
  value text not null check (value in ('up', 'maybe', 'skip')),
  updated_at timestamptz not null default now(),
  primary key (trip_place_id, user_id)
);
create index votes_trip_idx on public.votes (trip_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id),
  body text not null check (char_length(body) between 1 and 2000),
  trip_place_id uuid references public.trip_places (id) on delete set null,
  created_at timestamptz not null default now()
);
create index messages_trip_time_idx on public.messages (trip_id, created_at);

----------------------------------------------------------------------
-- Membership helpers (security definer so policies can use them without recursion)
----------------------------------------------------------------------

create function public.is_trip_member(p_trip uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = p_trip and m.user_id = (select auth.uid())
  );
$$;

create function public.is_trip_admin(p_trip uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = p_trip and m.user_id = (select auth.uid()) and m.role = 'admin'
  );
$$;

create function public.shares_trip_with(p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.trip_members mine
    join public.trip_members theirs on theirs.trip_id = mine.trip_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = p_user
  );
$$;

----------------------------------------------------------------------
-- Row level security
----------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.places enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_places enable row level security;
alter table public.votes enable row level security;
alter table public.messages enable row level security;

create policy "See your own profile and your trip mates'" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.shares_trip_with(id));
create policy "Update your own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Signed-in people can read places" on public.places
  for select to authenticated using (true);
create policy "Signed-in people can add places" on public.places
  for insert to authenticated with check (created_by = (select auth.uid()));

-- Trips are created and joined through create_trip() and join_trip(), never inserted directly.
create policy "Members see their trips" on public.trips
  for select to authenticated using (public.is_trip_member(id));
create policy "Admins update their trips" on public.trips
  for update to authenticated
  using (public.is_trip_admin(id)) with check (public.is_trip_admin(id));
create policy "Admins delete their trips" on public.trips
  for delete to authenticated using (public.is_trip_admin(id));

create policy "Members see who else is in the trip" on public.trip_members
  for select to authenticated using (public.is_trip_member(trip_id));
create policy "Leave a trip, or an admin removes someone" on public.trip_members
  for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_trip_admin(trip_id));

create policy "Members see the trip's places" on public.trip_places
  for select to authenticated using (public.is_trip_member(trip_id));
create policy "Members add places to the trip" on public.trip_places
  for insert to authenticated
  with check (public.is_trip_member(trip_id) and added_by = (select auth.uid()));
create policy "The adder or an admin edits a trip place" on public.trip_places
  for update to authenticated
  using (added_by = (select auth.uid()) or public.is_trip_admin(trip_id))
  with check (public.is_trip_member(trip_id));
create policy "The adder or an admin removes a trip place" on public.trip_places
  for delete to authenticated
  using (added_by = (select auth.uid()) or public.is_trip_admin(trip_id));

create policy "Members see the trip's votes" on public.votes
  for select to authenticated using (public.is_trip_member(trip_id));
create policy "Members cast their own vote" on public.votes
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_trip_member(trip_id));
create policy "Members change their own vote" on public.votes
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.is_trip_member(trip_id));
create policy "Members take back their own vote" on public.votes
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "Members read the trip chat" on public.messages
  for select to authenticated using (public.is_trip_member(trip_id));
create policy "Members post in the trip chat" on public.messages
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_trip_member(trip_id));

----------------------------------------------------------------------
-- Triggers
----------------------------------------------------------------------

-- Every new sign-in gets an empty profile; the app asks for a name next.
create function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Votes carry their trip id so realtime can filter by trip.
create function public.votes_set_trip_id()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  select tp.trip_id into new.trip_id from public.trip_places tp where tp.id = new.trip_place_id;
  new.updated_at := now();
  return new;
end;
$$;
create trigger votes_set_trip_id
  before insert or update on public.votes
  for each row execute function public.votes_set_trip_id();

-- A place is shortlisted when more than half the group votes it up (3 of 5).
create function public.refresh_trip_place_status(p_trip_place uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.trip_places tp
  set status = case
    when 2 * (select count(*) from public.votes v where v.trip_place_id = tp.id and v.value = 'up')
         > (select count(*) from public.trip_members m where m.trip_id = tp.trip_id)
    then 'shortlisted' else 'suggested' end
  where tp.id = p_trip_place and tp.status <> 'dropped';
$$;
revoke execute on function public.refresh_trip_place_status(uuid) from public, anon, authenticated;

create function public.votes_refresh_status()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.refresh_trip_place_status(coalesce(new.trip_place_id, old.trip_place_id));
  return null;
end;
$$;
create trigger votes_refresh_status
  after insert or update or delete on public.votes
  for each row execute function public.votes_refresh_status();

-- When the group grows or shrinks, "more than half" changes, so recheck every place.
create function public.members_refresh_status()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_trip uuid := coalesce(new.trip_id, old.trip_id);
  v_tp uuid;
begin
  for v_tp in select id from public.trip_places where trip_id = v_trip loop
    perform public.refresh_trip_place_status(v_tp);
  end loop;
  return null;
end;
$$;
create trigger members_refresh_status
  after insert or delete on public.trip_members
  for each row execute function public.members_refresh_status();

-- Adding a place counts as the adder's yes vote and drops a place card into the chat.
create function public.trip_places_after_insert()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text;
begin
  insert into public.votes (trip_place_id, user_id, trip_id, value)
  values (new.id, new.added_by, new.trip_id, 'up')
  on conflict do nothing;

  select p.name into v_name from public.places p where p.id = new.place_id;
  insert into public.messages (trip_id, user_id, body, trip_place_id)
  values (new.trip_id, new.added_by, 'Added ' || v_name || ' to the list', new.id);
  return null;
end;
$$;
create trigger trip_places_after_insert
  after insert on public.trip_places
  for each row execute function public.trip_places_after_insert();

----------------------------------------------------------------------
-- Functions the app calls
----------------------------------------------------------------------

-- Creates a trip and makes the caller its admin, in one step.
create function public.create_trip(
  p_name text,
  p_main_place_id uuid,
  p_start_date date default null,
  p_end_date date default null,
  p_budget_cap_inr int default null,
  p_start_city text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_trip uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to create a trip' using errcode = '28000';
  end if;

  insert into public.trips (name, main_place_id, start_date, end_date, budget_cap_inr, start_city, created_by)
  values (trim(p_name), p_main_place_id, p_start_date, p_end_date, p_budget_cap_inr, nullif(trim(p_start_city), ''), v_uid)
  returning id into v_trip;

  insert into public.trip_members (trip_id, user_id, role) values (v_trip, v_uid, 'admin');
  return v_trip;
end;
$$;
revoke execute on function public.create_trip(text, uuid, date, date, int, text) from public, anon;
grant execute on function public.create_trip(text, uuid, date, date, int, text) to authenticated;

-- What someone sees on an invite link before joining. Reveals only the trip name,
-- destination, dates and head count.
create function public.trip_invite_preview(p_code text)
returns table (
  trip_id uuid,
  trip_name text,
  destination text,
  start_date date,
  end_date date,
  member_count int,
  already_member boolean,
  status text
)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.name, p.name, t.start_date, t.end_date,
         (select count(*)::int from public.trip_members m where m.trip_id = t.id),
         exists (select 1 from public.trip_members m where m.trip_id = t.id and m.user_id = (select auth.uid())),
         t.status
  from public.trips t
  join public.places p on p.id = t.main_place_id
  where t.invite_code = p_code;
$$;
revoke execute on function public.trip_invite_preview(text) from public, anon;
grant execute on function public.trip_invite_preview(text) to authenticated;

-- Joins a trip from its invite code. A trip holds at most 8 people.
create function public.join_trip(p_code text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips;
  v_count int;
begin
  if v_uid is null then
    raise exception 'Sign in to join a trip' using errcode = '28000';
  end if;

  select * into v_trip from public.trips where invite_code = p_code for update;
  if not found then
    raise exception 'This invite link is not valid' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.trip_members where trip_id = v_trip.id and user_id = v_uid) then
    return v_trip.id;
  end if;

  if v_trip.status = 'done' then
    raise exception 'This trip is over' using errcode = 'P0001';
  end if;

  select count(*) into v_count from public.trip_members where trip_id = v_trip.id;
  if v_count >= 8 then
    raise exception 'This trip is full (8 people max)' using errcode = 'P0001';
  end if;

  insert into public.trip_members (trip_id, user_id, role) values (v_trip.id, v_uid, 'member');
  return v_trip.id;
end;
$$;
revoke execute on function public.join_trip(text) from public, anon;
grant execute on function public.join_trip(text) to authenticated;

-- Name search over the shared place list, used by "add a place by name".
create function public.search_places(p_query text, p_limit int default 8)
returns setof public.places
language sql stable set search_path = ''
as $$
  select p.*
  from public.places p
  where length(trim(p_query)) >= 2
    and (
      p.name ilike '%' || trim(p_query) || '%'
      or exists (select 1 from unnest(p.aliases) a where a ilike '%' || trim(p_query) || '%')
    )
  order by
    (lower(p.name) = lower(trim(p_query))) desc,
    (p.name ilike trim(p_query) || '%') desc,
    p.hype_score desc nulls last,
    p.name
  limit least(greatest(p_limit, 1), 20);
$$;
grant execute on function public.search_places(text, int) to authenticated;

----------------------------------------------------------------------
-- Realtime: chat, votes, places and members update live for everyone in the room
----------------------------------------------------------------------

alter publication supabase_realtime add table
  public.messages, public.votes, public.trip_places, public.trip_members;
