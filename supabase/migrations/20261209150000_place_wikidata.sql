-- Places found through Hidden gems come from Wikidata; keep its id so the same place is never saved twice.
alter table public.places add column wikidata_id text unique;
