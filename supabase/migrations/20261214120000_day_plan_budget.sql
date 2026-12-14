-- Day plan, budget settings and locking the plan.
--
-- Any member can arrange shortlisted places into days and change the budget settings while the trip
-- is being planned. The admin locks the plan: that freezes places, votes, days and the shortlist
-- (chat stays open), and unlocking opens everything again.

----------------------------------------------------------------------
-- Budget settings on the trip
----------------------------------------------------------------------

alter table public.trips
  add column budget_tier text not null default 'mid' check (budget_tier in ('backpacker', 'mid', 'comfort')),
  add column travel_mode text check (travel_mode in ('train_sleeper', 'train_3ac', 'bus', 'flight', 'car')),
  add column room_sharing int not null default 2 check (room_sharing between 1 and 4);

----------------------------------------------------------------------
-- Open (planning) versus locked
----------------------------------------------------------------------

-- True while the group can still change the plan.
create function public.is_trip_open(p_trip uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.trips t where t.id = p_trip and t.status = 'planning');
$$;
revoke execute on function public.is_trip_open(uuid) from public, anon;
grant execute on function public.is_trip_open(uuid) to authenticated;

-- Places and votes only change while the trip is open.
drop policy "Members add places to the trip" on public.trip_places;
create policy "Members add places to an open trip" on public.trip_places
  for insert to authenticated
  with check (public.is_trip_member(trip_id) and added_by = (select auth.uid()) and public.is_trip_open(trip_id));

drop policy "The adder or an admin edits a trip place" on public.trip_places;
create policy "The adder or an admin edits a trip place while open" on public.trip_places
  for update to authenticated
  using ((added_by = (select auth.uid()) or public.is_trip_admin(trip_id)) and public.is_trip_open(trip_id))
  with check (public.is_trip_member(trip_id));

drop policy "The adder or an admin removes a trip place" on public.trip_places;
create policy "The adder or an admin removes a trip place while open" on public.trip_places
  for delete to authenticated
  using ((added_by = (select auth.uid()) or public.is_trip_admin(trip_id)) and public.is_trip_open(trip_id));

drop policy "Members cast their own vote" on public.votes;
create policy "Members cast their own vote while open" on public.votes
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_trip_member(trip_id) and public.is_trip_open(trip_id));

drop policy "Members change their own vote" on public.votes;
create policy "Members change their own vote while open" on public.votes
  for update to authenticated
  using (user_id = (select auth.uid()) and public.is_trip_open(trip_id))
  with check (user_id = (select auth.uid()) and public.is_trip_member(trip_id));

drop policy "Members take back their own vote" on public.votes;
create policy "Members take back their own vote while open" on public.votes
  for delete to authenticated
  using (user_id = (select auth.uid()) and public.is_trip_open(trip_id));

-- The shortlist freezes while the trip is locked, so someone joining late doesn't change it.
create or replace function public.refresh_trip_place_status(p_trip_place uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.trip_places tp
  set status = case
    when 2 * (select count(*) from public.votes v where v.trip_place_id = tp.id and v.value = 'up')
         > (select count(*) from public.trip_members m where m.trip_id = tp.trip_id)
    then 'shortlisted' else 'suggested' end
  where tp.id = p_trip_place and tp.status <> 'dropped' and public.is_trip_open(tp.trip_id);
$$;
revoke execute on function public.refresh_trip_place_status(uuid) from public, anon, authenticated;

-- Unlocking brings the shortlist back in step with the votes and the group size.
create function public.trips_after_reopen()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_tp uuid;
begin
  for v_tp in select id from public.trip_places where trip_id = new.id loop
    perform public.refresh_trip_place_status(v_tp);
  end loop;
  return null;
end;
$$;
create trigger trips_after_reopen
  after update of status on public.trips
  for each row when (old.status = 'locked' and new.status = 'planning')
  execute function public.trips_after_reopen();

----------------------------------------------------------------------
-- Functions the app calls
----------------------------------------------------------------------

-- Puts places on days (null takes a place off the plan). Any member, while the trip is open.
create function public.set_trip_place_days(p_trip uuid, p_ids uuid[], p_days int[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_trip_member(p_trip) then
    raise exception 'You are not in this trip.' using errcode = '42501';
  end if;
  if not public.is_trip_open(p_trip) then
    raise exception 'The plan is locked. Ask the admin to unlock it first.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_ids, 1), 0) <> coalesce(array_length(p_days, 1), 0) then
    raise exception 'Each place needs a day.' using errcode = '22023';
  end if;
  update public.trip_places tp
  set day_no = d.day_no
  from unnest(p_ids, p_days) as d(id, day_no)
  where tp.id = d.id and tp.trip_id = p_trip;
end;
$$;
revoke execute on function public.set_trip_place_days(uuid, uuid[], int[]) from public, anon;
grant execute on function public.set_trip_place_days(uuid, uuid[], int[]) to authenticated;

-- Budget settings: style, how the group gets there, people per room, the cap and the starting city.
create function public.set_trip_budget(
  p_trip uuid,
  p_tier text,
  p_travel_mode text,
  p_room_sharing int,
  p_budget_cap_inr int,
  p_start_city text
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_trip_member(p_trip) then
    raise exception 'You are not in this trip.' using errcode = '42501';
  end if;
  if not public.is_trip_open(p_trip) then
    raise exception 'The plan is locked. Ask the admin to unlock it first.' using errcode = '42501';
  end if;
  update public.trips
  set budget_tier = p_tier,
      travel_mode = p_travel_mode,
      room_sharing = p_room_sharing,
      budget_cap_inr = p_budget_cap_inr,
      start_city = nullif(btrim(p_start_city), '')
  where id = p_trip;
end;
$$;
revoke execute on function public.set_trip_budget(uuid, text, text, int, int, text) from public, anon;
grant execute on function public.set_trip_budget(uuid, text, text, int, int, text) to authenticated;

----------------------------------------------------------------------
-- Realtime: budget settings and the lock update live for everyone in the room
----------------------------------------------------------------------

alter publication supabase_realtime add table public.trips;
