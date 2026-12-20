-- The group's own amounts for lines of the budget, used instead of the app's estimate: a quote from
-- a car rental, rooms already booked, or just a better guess. Keyed by line, for example
--   {"stay": {"amount": 24000, "per": "group"}, "food": {"amount": 3000, "per": "person"}}
-- A line that isn't here uses the app's estimate. Anyone in the trip can change them while the plan
-- is open, like the other budget settings.

alter table public.trips
  add column own_costs jsonb not null default '{}'::jsonb
  check (jsonb_typeof(own_costs) = 'object');

comment on column public.trips.own_costs is
  'Budget lines where the group typed its own amount in rupees, per person or for the whole group.';

-- One line at a time, so two friends changing different lines don't undo each other.
-- p_amount null puts that line back to the app's estimate; p_part null as well does so for every line.
create function public.set_trip_own_cost(p_trip uuid, p_part text, p_amount int, p_per text)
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
  if p_part is null and p_amount is null then
    update public.trips set own_costs = '{}'::jsonb where id = p_trip;
    return;
  end if;
  if p_part is null or p_part not in ('travel', 'stay', 'food', 'local', 'entry') then
    raise exception 'That is not a line of the budget.' using errcode = '22023';
  end if;
  if p_amount is null then
    update public.trips set own_costs = own_costs - p_part where id = p_trip;
    return;
  end if;
  if p_amount < 0 or p_amount > 10000000 then
    raise exception 'Type an amount from ₹0 to ₹1,00,00,000.' using errcode = '22023';
  end if;
  if p_per is null or p_per not in ('person', 'group') then
    raise exception 'Say if the amount is per person or for the whole group.' using errcode = '22023';
  end if;
  update public.trips
    set own_costs = own_costs || jsonb_build_object(p_part, jsonb_build_object('amount', p_amount, 'per', p_per))
    where id = p_trip;
end;
$$;

revoke execute on function public.set_trip_own_cost(uuid, text, int, text) from public, anon;
grant execute on function public.set_trip_own_cost(uuid, text, int, text) to authenticated;
