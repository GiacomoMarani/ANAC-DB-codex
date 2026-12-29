-- Indice riassuntivo dello storico ANAC (2019-oggi): una riga per impresa, ente e gruppo CPV (3 cifre).
-- Solo lotti da 500.000 € in su (importo del lotto, altrimenti di aggiudicazione).
-- Lo storico completo resta negli SQLite locali (data/anac_YYYY.sqlite); questa tabella serve
-- alla profilazione in produzione e all'abbinamento con i bandi aperti per ente già vinto.
-- Aggiornata da scripts/sync-esiti.mjs (vedi 20261228020000_esiti_lotti.sql).
create table if not exists public.storico_vincite (
  cod_fisc text not null,
  stazione_appaltante text not null,
  cpv3 text not null,
  lotti integer not null,
  importo_totale numeric,
  prima_data date,
  ultima_data date,
  primary key (cod_fisc, stazione_appaltante, cpv3)
);

-- Letta solo lato server con la service role: nessuna policy per anon/authenticated
alter table public.storico_vincite enable row level security;
