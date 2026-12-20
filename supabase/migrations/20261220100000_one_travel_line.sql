-- "Getting there" (travel) and "Getting around" (local) are now one budget line, "Travel", kept under
-- 'travel'. Where a group typed both amounts the same way, they are added together; otherwise the travel
-- amount stays as typed and the local one goes, since the two can't be added without knowing the rest.
update public.trips
  set own_costs = case
      when own_costs #>> '{travel,per}' = own_costs #>> '{local,per}' then
        jsonb_set(own_costs, '{travel,amount}',
          to_jsonb((own_costs #>> '{travel,amount}')::int + (own_costs #>> '{local,amount}')::int))
      else own_costs
    end - 'local'
  where own_costs ? 'local';

-- The same function as before, without the 'local' line.
create or replace function public.set_trip_own_cost(p_trip uuid, p_part text, p_amount int, p_per text)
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
  if p_part is null or p_part not in ('travel', 'stay', 'food', 'entry') then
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
