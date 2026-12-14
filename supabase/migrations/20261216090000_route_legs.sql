-- Road routes between two places, saved the first time anyone's map needs them so the routing
-- service (OpenRouteService, or the public OSRM server) is asked once per pair of places, ever.
-- Shared by every trip: a road between two points is the same for everyone.

create table public.route_legs (
  -- "lat,lng>lat,lng" with 5 decimals (about 1 m), the two ends in sorted order.
  key text primary key check (key ~ '^-?\d{1,2}\.\d{5},-?\d{1,3}\.\d{5}>-?\d{1,2}\.\d{5},-?\d{1,3}\.\d{5}$'),
  km numeric(7, 1) not null check (km >= 0 and km < 5000),
  minutes integer not null check (minutes >= 0 and minutes < 10000),
  -- The road as an encoded polyline (precision 5), running from the key's first end to its second.
  path text not null check (length(path) between 2 and 100000),
  source text not null check (source in ('ors', 'osrm')),
  created_at timestamptz not null default now()
);

alter table public.route_legs enable row level security;

create policy "Signed-in people read road routes"
  on public.route_legs for select to authenticated using (true);

create policy "Signed-in people save road routes"
  on public.route_legs for insert to authenticated with check (true);

grant select, insert on public.route_legs to authenticated;
