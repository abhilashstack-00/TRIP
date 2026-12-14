-- When each day of the plan starts, for the clock times in the Plan tab's day timeline.
-- One time for the whole trip so everyone sees the same timeline; anyone in the trip can change it
-- while the plan is open, like the budget settings.

alter table public.trips
  add column day_start smallint not null default 480
  check (day_start between 300 and 720 and day_start % 15 = 0);

comment on column public.trips.day_start is
  'When each day of the plan starts, in minutes after midnight India time (480 = 8:00 AM).';

create function public.set_trip_day_start(p_trip uuid, p_minutes int)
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
  if p_minutes is null or p_minutes < 300 or p_minutes > 720 or p_minutes % 15 <> 0 then
    raise exception 'Pick a start time between 5:00 AM and 12:00 noon.' using errcode = '22023';
  end if;
  update public.trips set day_start = p_minutes where id = p_trip;
end;
$$;

revoke execute on function public.set_trip_day_start(uuid, int) from public, anon;
grant execute on function public.set_trip_day_start(uuid, int) to authenticated;
