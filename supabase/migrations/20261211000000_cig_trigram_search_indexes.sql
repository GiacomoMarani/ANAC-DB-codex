-- Già applicata sul progetto Supabase l'11/12/2026 (qui per tenerne traccia nel repo).
-- Ricerca libera su /api/cig e lib/sources/anac.ts: ilike '%parola%' su 4 colonne in OR.
-- Misurato: "manutenzione strade" da 2.754 ms (seq scan) a 2,6 ms.
create extension if not exists pg_trgm with schema extensions;

create index if not exists idx_cig_trgm_cig on public.cig using gin (cig extensions.gin_trgm_ops);
create index if not exists idx_cig_trgm_oggetto on public.cig using gin (oggetto_gara extensions.gin_trgm_ops);
create index if not exists idx_cig_trgm_cpv on public.cig using gin (descrizione_cpv extensions.gin_trgm_ops);
create index if not exists idx_cig_trgm_stazione on public.cig using gin (denominazione_amministrazione_appaltante extensions.gin_trgm_ops);

analyze public.cig;
