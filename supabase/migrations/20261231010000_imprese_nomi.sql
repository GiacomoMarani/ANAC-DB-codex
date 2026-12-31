-- Ricerca per nome azienda nella profilazione: un nome per ogni codice fiscale.
-- I nomi arrivano da aggiudicatari e dagli esiti ANAC (esiti_lotti.vincitori), ma solo per i lotti
-- con un unico vincitore: con più vincitori non si sa quale nome va con quale codice fiscale.
-- lotti = lotti vinti dal 2019 (storico_vincite), per mettere prima le imprese più attive.
-- Aggiornata da scripts/sync-esiti.mjs con refresh_imprese_nomi().
create materialized view if not exists public.imprese_nomi as
with singoli as (
  select cig, min(cod_fisc) cod_fisc from public.vincite_lotti group by cig having count(*) = 1
), nomi as (
  select s.cod_fisc, e.vincitori den from singoli s join public.esiti_lotti e using (cig)
  where e.vincitori is not null
  union all
  select codice_fiscale, denominazione from public.aggiudicatari
  where codice_fiscale is not null and denominazione is not null
), per_cf as (
  select cod_fisc, mode() within group (order by upper(trim(den))) den, count(*) righe
  from nomi group by cod_fisc
), norm as (
  select p.cod_fisc, p.den, coalesce(v.lotti, p.righe) lotti,
    trim(regexp_replace(upper(extensions.unaccent(p.den)), '[^A-Z0-9]+', ' ', 'g')) nome_norm
  from per_cf p
  left join (select cod_fisc, sum(lotti) lotti from public.storico_vincite group by cod_fisc) v using (cod_fisc)
)
select cod_fisc, den denominazione, lotti, nome_norm,
  -- il nome senza forma giuridica (e quel che segue): "TIM S P A" -> "TIM"
  trim(regexp_replace(nome_norm,
    ' (S ?P ?A|S ?R ?L ?S?|S ?N ?C|S ?A ?S|SOCIETA PER AZIONI|SOCIETA A RESPONSABILITA LIMITATA)( .*)?$', '')) nucleo
from norm;

create unique index if not exists imprese_nomi_cf on public.imprese_nomi (cod_fisc);
create index if not exists imprese_nomi_trgm on public.imprese_nomi using gin (nome_norm extensions.gin_trgm_ops);

-- Le viste materializzate non hanno RLS: leggibili solo lato server (service role)
revoke all on public.imprese_nomi from anon, authenticated;

-- Ogni parola cercata deve essere l'inizio di una parola del nome ("TIM" non trova "MULTIMED").
-- Prima il nome esatto, poi i nomi che iniziano con la ricerca, poi le imprese con più lotti;
-- a parità, le P.IVA prima dei codici fiscali di persone.
create or replace function public.cerca_imprese(q text, n integer default 10)
returns table (cod_fisc text, denominazione text, lotti bigint)
language sql stable set search_path = public, extensions as $$
  with p as (select trim(regexp_replace(upper(unaccent(q)), '[^A-Z0-9]+', ' ', 'g')) q)
  select i.cod_fisc, i.denominazione, i.lotti from imprese_nomi i, p
  where p.q <> '' and i.nome_norm ~ ('\m' || replace(p.q, ' ', '.*\m'))
  order by i.nucleo = p.q desc, (i.nome_norm = p.q or i.nome_norm like p.q || ' %') desc, i.lotti desc,
    i.cod_fisc ~ '^[0-9]{11}$' desc
  limit least(greatest(n, 1), 50)
$$;

create or replace function public.refresh_imprese_nomi()
returns void language sql security definer set search_path = public as $$
  refresh materialized view concurrently public.imprese_nomi
$$;

revoke all on function public.cerca_imprese(text, integer) from public, anon, authenticated;
revoke all on function public.refresh_imprese_nomi() from public, anon, authenticated;
grant execute on function public.cerca_imprese(text, integer) to service_role;
grant execute on function public.refresh_imprese_nomi() to service_role;
