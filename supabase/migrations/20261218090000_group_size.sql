-- How many people are going, for the budget. Friends who haven't joined the trip room (or don't use
-- the app) still share the rooms, cars and cabs, so the group sets its own head count. Null means
-- "everyone in the trip room". Anyone in the trip can change it while the plan is open, like the
-- other budget settings.

alter table public.trips
  add column group_size smallint
  check (group_size between 1 and 99);

comment on column public.trips.group_size is
  'People going on the trip, for splitting the budget; null counts the members of the trip room.';

create function public.set_trip_group_size(p_trip uuid, p_people int)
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
  if p_people is not null and (p_people < 1 or p_people > 99) then
    raise exception 'Pick between 1 and 99 people.' using errcode = '22023';
  end if;
  update public.trips set group_size = p_people where id = p_trip;
end;
$$;

revoke execute on function public.set_trip_group_size(uuid, int) from public, anon;
grant execute on function public.set_trip_group_size(uuid, int) to authenticated;
