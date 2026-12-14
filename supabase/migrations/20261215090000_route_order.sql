-- The order each day's places are visited in.
--
-- A day is in "auto order" while none of its places has a stop_no: the app works out the shortest
-- loop from the base. Once someone reorders a day (or switches Auto off), every place on it gets a
-- stop_no and the day keeps that order until someone switches Auto back on.

alter table public.trip_places
  add column stop_no int check (stop_no between 1 and 100);

-- Moving a place to another day, or planning the days again, puts it back in auto order. On a day
-- that is in a fixed order it goes at the end.
create or replace function public.set_trip_place_days(p_trip uuid, p_ids uuid[], p_days int[])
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
  set day_no = d.day_no, stop_no = null
  from unnest(p_ids, p_days) as d(id, day_no)
  where tp.id = d.id and tp.trip_id = p_trip;
end;
$$;

-- Sets the order of one day's places, first to last. An empty or null list switches the day back
-- to auto order. Places on the day that are left out of the list go after the listed ones.
create function public.set_trip_day_order(p_trip uuid, p_day int, p_ids uuid[])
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
  if p_day is null or p_day < 1 then
    raise exception 'Pick a day.' using errcode = '22023';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 100 then
    raise exception 'Too many places for one day.' using errcode = '22023';
  end if;

  update public.trip_places
  set stop_no = null
  where trip_id = p_trip and day_no = p_day and stop_no is not null;

  update public.trip_places tp
  set stop_no = o.ord::int
  from unnest(p_ids) with ordinality as o(id, ord)
  where tp.id = o.id and tp.trip_id = p_trip and tp.day_no = p_day;
end;
$$;
revoke execute on function public.set_trip_day_order(uuid, int, uuid[]) from public, anon;
grant execute on function public.set_trip_day_order(uuid, int, uuid[]) to authenticated;
