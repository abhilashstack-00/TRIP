-- Places can now be added by tapping the map, so record that as their source.
alter table public.trip_places drop constraint trip_places_source_check;
alter table public.trip_places
  add constraint trip_places_source_check check (source in ('name', 'map', 'reel', 'text', 'gem'));
