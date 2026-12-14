-- No more voting. Every place someone adds is on the trip straight away, and anyone in the trip can
-- take any place off it while the plan is open. The votes table and its rows stay for the record,
-- but nothing reads or writes them any more.

-- The shortlist used to follow the votes; now nothing changes a place's status.
drop trigger votes_refresh_status on public.votes;
drop trigger members_refresh_status on public.trip_members;
drop trigger trips_after_reopen on public.trips;
drop function public.votes_refresh_status();
drop function public.members_refresh_status();
drop function public.trips_after_reopen();
drop function public.refresh_trip_place_status(uuid);

-- Adding a place no longer counts as the adder's vote. It still drops a place card into the chat.
create or replace function public.trip_places_after_insert()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text;
begin
  select p.name into v_name from public.places p where p.id = new.place_id;
  insert into public.messages (trip_id, user_id, body, trip_place_id)
  values (new.trip_id, new.added_by, 'Added ' || v_name || ' to the list', new.id);
  return null;
end;
$$;

-- Every place is on the trip.
alter table public.trip_places alter column status set default 'shortlisted';
update public.trip_places set status = 'shortlisted' where status = 'suggested';

-- Anyone in the trip removes any place, while the plan is open.
drop policy "The adder or an admin removes a trip place while open" on public.trip_places;
create policy "Members remove a trip place while open" on public.trip_places
  for delete to authenticated
  using (public.is_trip_member(trip_id) and public.is_trip_open(trip_id));

-- Nobody votes any more.
revoke insert, update, delete on public.votes from authenticated;
