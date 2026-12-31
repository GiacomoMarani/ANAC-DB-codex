-- Vincitori di un lotto: serve alla profilazione per riconoscere i lotti con più vincitori
create index if not exists vincite_lotti_cig on public.vincite_lotti (cig);
