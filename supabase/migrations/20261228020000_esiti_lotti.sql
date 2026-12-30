-- Esiti delle gare (ANAC open data, CC BY-SA 4.0) e storico vincite aggiornabile mese per mese.
-- Caricamento iniziale: scripts/load-esiti-storico.mjs. Aggiornamento: scripts/sync-esiti.mjs (operazione pianificata di Windows, il 15 del mese: scripts/sync-esiti.cmd).

-- Un lotto aggiudicato, da 40.000 € in su, affidamenti diretti esclusi, con ribasso e numero di offerte
create table if not exists public.esiti_lotti (
  cig text primary key,
  ente_key text not null,        -- nome dell'ente normalizzato (chiaveEnte)
  centrale_key text,             -- centrale di committenza, se diversa dall'ente
  divisione text not null,       -- CPV, 2 cifre
  oggetto text,
  importo_lotto numeric not null,
  importo_aggiudicazione numeric,
  ribasso numeric not null,
  offerte integer not null,
  minor_prezzo boolean,          -- null: criterio non comunicato
  data date not null,            -- comunicazione dell'esito, altrimenti aggiudicazione o file ANAC
  vincitori text
);
create index if not exists esiti_lotti_ente on public.esiti_lotti (ente_key, divisione, data desc);
create index if not exists esiti_lotti_centrale on public.esiti_lotti (centrale_key, divisione, data desc) where centrale_key is not null;

-- Dettaglio da cui si ricalcola storico_vincite: lotti da 500.000 € in su
create table if not exists public.vincite_lotti (
  cig text not null,
  cod_fisc text not null,
  stazione_appaltante text not null,
  cpv3 text not null,
  importo numeric not null,
  data date,
  primary key (cod_fisc, cig)
);

create table if not exists public.esiti_caricamenti (
  mese text primary key,
  esiti integer not null,
  vincite integer not null,
  caricato_il timestamptz not null default now()
);

-- Ricalcola storico_vincite solo per le imprese indicate
create or replace function public.aggiorna_storico_vincite(imprese text[])
returns void language sql set search_path = '' as $$
  delete from public.storico_vincite where cod_fisc = any(imprese);
  insert into public.storico_vincite (cod_fisc, stazione_appaltante, cpv3, lotti, importo_totale, prima_data, ultima_data)
  select cod_fisc, stazione_appaltante, cpv3, count(*), round(sum(importo), 2), min(data), max(data)
  from public.vincite_lotti where cod_fisc = any(imprese)
  group by cod_fisc, stazione_appaltante, cpv3;
$$;
revoke execute on function public.aggiorna_storico_vincite(text[]) from public, anon, authenticated;
grant execute on function public.aggiorna_storico_vincite(text[]) to service_role;

-- Lette e scritte solo lato server con la service role: nessuna policy per anon/authenticated
alter table public.esiti_lotti enable row level security;
alter table public.vincite_lotti enable row level security;
alter table public.esiti_caricamenti enable row level security;
