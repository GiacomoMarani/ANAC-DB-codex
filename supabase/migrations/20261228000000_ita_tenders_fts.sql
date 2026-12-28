-- ita_tenders: colonna full-text "fts" + indice GIN (come intl_tenders.fts / idx_bandolo_fts).
-- Include anche cig e codice_cpv, cercati oggi dal fallback ilike, così la ricerca non perde i codici.
-- Tabella ~25k righe / 18 MB: la riscrittura per la colonna STORED richiede pochi secondi.
alter table public.ita_tenders
  add column if not exists fts tsvector
  generated always as (
    to_tsvector('italian',
      coalesce(oggetto, '') || ' ' ||
      coalesce(descrizione, '') || ' ' ||
      coalesce(stazione_appaltante, '') || ' ' ||
      coalesce(cig, '') || ' ' ||
      coalesce(codice_cpv, ''))
  ) stored;

create index if not exists idx_ita_fts on public.ita_tenders using gin (fts);

-- Rollback:
-- drop index if exists public.idx_ita_fts;
-- alter table public.ita_tenders drop column if exists fts;
