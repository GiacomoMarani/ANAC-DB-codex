-- Ricalcola cpv_code, provincia_norm e regione sulle righe già presenti in cig.
-- Da applicare dopo 20261215000000_cig_cpv_luogo_strutturali.sql e dopo aver caricato il
-- vocabolario CPV (scripts/load-cpv-vocabolario.mjs). Assegnare provincia a se stessa fa
-- scattare il trigger trg_cig_deriva_cpv_luogo (before update of ... provincia ...).
update public.cig set provincia = provincia;

analyze public.cig;
