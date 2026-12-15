-- Codice CPV, divisione, provincia e regione come colonne vere della tabella cig,
-- calcolate dal database con un trigger (prima erano ricavate dall'app a ogni pagina).
--
-- La PVL ANAC fornisce solo la descrizione del CPV ("Servizi di ingegneria"), non il codice:
-- il codice si ricava dal vocabolario CPV 2008, dove le etichette italiane sono univoche.
-- Il campo provincia della PVL è eterogeneo (provincia, regione NUTS, a volte il comune):
-- geo_luoghi lo riconduce a provincia/regione quando possibile.
--
-- Ordine di applicazione:
--   1. questa migrazione (struttura, luoghi, trigger, vista)
--   2. node --env-file=.env.local scripts/load-cpv-vocabolario.mjs  (9.454 codici CPV)
--   3. 20261215000100_cig_cpv_luogo_backfill.sql                    (ricalcolo righe esistenti)

create extension if not exists unaccent with schema extensions;

-- Normalizzazione per i confronti: minuscolo, senza accenti, solo [a-z0-9] separati da spazio.
create or replace function public.norm_txt(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, ''))),
                              '[^a-z0-9]+', ' ', 'g'))
$$;

-- ─── Vocabolario CPV 2008 ────────────────────────────────────────────────────
create table if not exists public.cpv_vocabolario (
  code         char(8) primary key,          -- 8 cifre, senza cifra di controllo
  check_digit  char(1),
  label_it     text not null,
  label_norm   text generated always as (public.norm_txt(label_it)) stored,
  livello      smallint not null check (livello between 1 and 5), -- 1 = divisione
  parent_code  char(8),
  divisione    char(2) not null
);
create index if not exists idx_cpv_vocabolario_label_norm on public.cpv_vocabolario (label_norm);
create index if not exists idx_cpv_vocabolario_livello on public.cpv_vocabolario (livello);

alter table public.cpv_vocabolario enable row level security;
drop policy if exists "Accesso pubblico in lettura cpv_vocabolario" on public.cpv_vocabolario;
create policy "Accesso pubblico in lettura cpv_vocabolario" on public.cpv_vocabolario for select using (true);

-- ─── Luoghi: province, regioni e varianti ────────────────────────────────────
create table if not exists public.geo_luoghi (
  nome_norm  text primary key,               -- public.norm_txt(nome)
  provincia  text,                           -- null se il nome è una regione
  regione    text not null
);
alter table public.geo_luoghi enable row level security;
drop policy if exists "Accesso pubblico in lettura geo_luoghi" on public.geo_luoghi;
create policy "Accesso pubblico in lettura geo_luoghi" on public.geo_luoghi for select using (true);

insert into public.geo_luoghi (nome_norm, provincia, regione)
select public.norm_txt(p), p, r from (values
  ('Chieti','Abruzzo'),('L''Aquila','Abruzzo'),('Pescara','Abruzzo'),('Teramo','Abruzzo'),
  ('Matera','Basilicata'),('Potenza','Basilicata'),
  ('Catanzaro','Calabria'),('Cosenza','Calabria'),('Crotone','Calabria'),('Reggio Calabria','Calabria'),('Vibo Valentia','Calabria'),
  ('Avellino','Campania'),('Benevento','Campania'),('Caserta','Campania'),('Napoli','Campania'),('Salerno','Campania'),
  ('Bologna','Emilia-Romagna'),('Ferrara','Emilia-Romagna'),('Forlì-Cesena','Emilia-Romagna'),('Modena','Emilia-Romagna'),
  ('Parma','Emilia-Romagna'),('Piacenza','Emilia-Romagna'),('Ravenna','Emilia-Romagna'),('Reggio Emilia','Emilia-Romagna'),('Rimini','Emilia-Romagna'),
  ('Gorizia','Friuli-Venezia Giulia'),('Pordenone','Friuli-Venezia Giulia'),('Trieste','Friuli-Venezia Giulia'),('Udine','Friuli-Venezia Giulia'),
  ('Frosinone','Lazio'),('Latina','Lazio'),('Rieti','Lazio'),('Roma','Lazio'),('Viterbo','Lazio'),
  ('Genova','Liguria'),('Imperia','Liguria'),('La Spezia','Liguria'),('Savona','Liguria'),
  ('Bergamo','Lombardia'),('Brescia','Lombardia'),('Como','Lombardia'),('Cremona','Lombardia'),('Lecco','Lombardia'),('Lodi','Lombardia'),
  ('Mantova','Lombardia'),('Milano','Lombardia'),('Monza e della Brianza','Lombardia'),('Pavia','Lombardia'),('Sondrio','Lombardia'),('Varese','Lombardia'),
  ('Ancona','Marche'),('Ascoli Piceno','Marche'),('Fermo','Marche'),('Macerata','Marche'),('Pesaro e Urbino','Marche'),
  ('Campobasso','Molise'),('Isernia','Molise'),
  ('Alessandria','Piemonte'),('Asti','Piemonte'),('Biella','Piemonte'),('Cuneo','Piemonte'),('Novara','Piemonte'),('Torino','Piemonte'),
  ('Verbano-Cusio-Ossola','Piemonte'),('Vercelli','Piemonte'),
  ('Bari','Puglia'),('Barletta-Andria-Trani','Puglia'),('Brindisi','Puglia'),('Foggia','Puglia'),('Lecce','Puglia'),('Taranto','Puglia'),
  ('Cagliari','Sardegna'),('Nuoro','Sardegna'),('Oristano','Sardegna'),('Sassari','Sardegna'),('Sud Sardegna','Sardegna'),
  ('Agrigento','Sicilia'),('Caltanissetta','Sicilia'),('Catania','Sicilia'),('Enna','Sicilia'),('Messina','Sicilia'),('Palermo','Sicilia'),
  ('Ragusa','Sicilia'),('Siracusa','Sicilia'),('Trapani','Sicilia'),
  ('Arezzo','Toscana'),('Firenze','Toscana'),('Grosseto','Toscana'),('Livorno','Toscana'),('Lucca','Toscana'),('Massa-Carrara','Toscana'),
  ('Pisa','Toscana'),('Pistoia','Toscana'),('Prato','Toscana'),('Siena','Toscana'),
  ('Bolzano','Trentino-Alto Adige'),('Trento','Trentino-Alto Adige'),
  ('Perugia','Umbria'),('Terni','Umbria'),
  ('Aosta','Valle d''Aosta'),
  ('Belluno','Veneto'),('Padova','Veneto'),('Rovigo','Veneto'),('Treviso','Veneto'),('Venezia','Veneto'),('Verona','Veneto'),('Vicenza','Veneto')
) v(p, r)
on conflict (nome_norm) do nothing;

-- Regioni (il campo NUTS della PVL spesso riporta la regione)
insert into public.geo_luoghi (nome_norm, provincia, regione)
select public.norm_txt(r), null, r from (select distinct regione r from public.geo_luoghi) s
on conflict (nome_norm) do nothing;

-- Varianti frequenti nei dati PVL / NUTS
insert into public.geo_luoghi (nome_norm, provincia, regione)
select public.norm_txt(alias), g.provincia, g.regione
from (values
  ('Monza e Brianza','Monza e della Brianza'),('Monza','Monza e della Brianza'),('Forlì','Forlì-Cesena'),
  ('Pesaro','Pesaro e Urbino'),('Bolzano/Bozen','Bolzano'),('Aosta/Aoste','Aosta'),
  ('Reggio nell''Emilia','Reggio Emilia'),('Reggio di Calabria','Reggio Calabria')
) a(alias, provincia)
join public.geo_luoghi g on g.nome_norm = public.norm_txt(a.provincia)
on conflict (nome_norm) do nothing;

insert into public.geo_luoghi (nome_norm, provincia, regione)
select public.norm_txt(alias), null, regione from (values
  ('Trentino-Alto Adige/Südtirol','Trentino-Alto Adige'),('Provincia Autonoma di Bolzano/Bozen','Trentino-Alto Adige'),
  ('Provincia Autonoma di Trento','Trentino-Alto Adige'),('Valle d''Aosta/Vallée d''Aoste','Valle d''Aosta')
) a(alias, regione)
on conflict (nome_norm) do nothing;

-- ─── Colonne derivate su cig ─────────────────────────────────────────────────
alter table public.cig
  add column if not exists cpv_code       char(8) references public.cpv_vocabolario (code),
  add column if not exists cpv_divisione  char(2) generated always as (left(cpv_code, 2)) stored,
  add column if not exists provincia_norm text,
  add column if not exists regione        text;

create or replace function public.cig_deriva_cpv_luogo() returns trigger
language plpgsql set search_path = '' as $$
declare
  luogo text;
begin
  -- CPV: codice esplicito ("42933000-5") oppure descrizione da abbinare al vocabolario
  if new.descrizione_cpv ~ '^\d{8}' then
    select v.code into new.cpv_code from public.cpv_vocabolario v where v.code = left(new.descrizione_cpv, 8);
  else
    select v.code into new.cpv_code from public.cpv_vocabolario v
    where v.label_norm = public.norm_txt(new.descrizione_cpv) order by v.code limit 1;
  end if;

  -- Luogo: provincia (o, in mancanza, la sezione regionale) → provincia/regione
  luogo := regexp_replace(public.norm_txt(coalesce(new.provincia, new.sezione_regionale)), '^sezione regionale ', '');
  select g.provincia, g.regione into new.provincia_norm, new.regione from public.geo_luoghi g where g.nome_norm = luogo;
  return new;
end
$$;

drop trigger if exists trg_cig_deriva_cpv_luogo on public.cig;
create trigger trg_cig_deriva_cpv_luogo
  before insert or update of descrizione_cpv, provincia, sezione_regionale on public.cig
  for each row execute function public.cig_deriva_cpv_luogo();

create index if not exists idx_cig_active_cpv_divisione on public.cig (cpv_divisione) where stato = 'active';
create index if not exists idx_cig_active_regione on public.cig (regione) where stato = 'active';
create index if not exists idx_cig_cpv_code on public.cig (cpv_code);

-- ─── Vista per l'app: gara con etichetta CPV ─────────────────────────────────
create or replace view public.cig_gare with (security_invoker = true) as
select c.cig, c.oggetto_gara, c.descrizione_cpv, c.cpv_code, c.cpv_divisione, v.label_it as cpv_label,
       c.provincia, c.sezione_regionale, c.provincia_norm, c.regione,
       c.oggetto_principale_contratto, c.importo_lotto, c.data_pubblicazione, c.data_scadenza_offerta,
       c.denominazione_amministrazione_appaltante, c.anac_id_avviso, c.stato
from public.cig c
left join public.cpv_vocabolario v on v.code = c.cpv_code;

notify pgrst, 'reload schema';
