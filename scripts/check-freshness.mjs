// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
/**
 * check-freshness.mjs
 * Controlla che ogni fonte sia stata aggiornata di recente.
 * Esce con codice 1 se almeno una fonte e' ferma oltre la soglia
 * (il workflow check-freshness.yml apre allora una issue).
 *
 * Usage: node scripts/check-freshness.mjs
 */

import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("❌ Mancano NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// Per ogni fonte: tabella, colonna data da controllare, filtro opzionale, giorni massimi
const CHECKS = [
  // ANAC: data di pubblicazione dell'ultimo bando (nel weekend ANAC pubblica poco)
  { name: "ANAC PVL",              table: "cig",          column: "data_pubblicazione", maxDays: 4 },
  { name: "ITA",                   table: "ita_tenders",  column: "scraped_at",         maxDays: 2 },
  { name: "BOAMP",                 table: "intl_tenders", column: "synced_at", source: "boamp",                 maxDays: 2 },
  // Contracts Finder: nelle festivita' UK non esce nulla per giorni; se l'API da' errore fallisce il sync
  { name: "Contracts Finder",      table: "intl_tenders", column: "synced_at", source: "contracts-finder",      maxDays: 5 },
  { name: "Grants.gov",            table: "intl_tenders", column: "synced_at", source: "grants.gov",            maxDays: 2 },
  { name: "EU Funding Portal",     table: "intl_tenders", column: "synced_at", source: "ec.europa.eu",          maxDays: 2 },
  { name: "RSS lazioeuropa",       table: "intl_tenders", column: "synced_at", source: "lazioeuropa.it",        maxDays: 2 },
  { name: "RSS fondazioneconilsud", table: "intl_tenders", column: "synced_at", source: "fondazioneconilsud.it", maxDays: 2 },
  { name: "RSS regione.basilicata", table: "intl_tenders", column: "synced_at", source: "regione.basilicata.it", maxDays: 2 },
];

async function lastDate(check) {
  let q = supabase
    .from(check.table)
    .select(check.column)
    .not(check.column, "is", null)
    .order(check.column, { ascending: false })
    .limit(1);
  if (check.source) q = q.eq("source", check.source);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data?.[0]?.[check.column] ?? null;
}

const now = Date.now();
const stale = [];

console.log("| Fonte | Ultimo aggiornamento | Giorni | Stato |");
console.log("|---|---|---|---|");

for (const check of CHECKS) {
  let last = null;
  let errMsg = null;
  try {
    last = await lastDate(check);
  } catch (e) {
    errMsg = e.message;
  }
  const days = last ? (now - new Date(last).getTime()) / 86_400_000 : null;
  const ok = days !== null && days <= check.maxDays;
  const stato = errMsg ? `❌ errore: ${errMsg}` : ok ? "✅" : `🚨 ferma (soglia ${check.maxDays} gg)`;
  console.log(`| ${check.name} | ${last ? String(last).slice(0, 16) : "nessun dato"} | ${days === null ? "-" : days.toFixed(1)} | ${stato} |`);
  if (!ok) stale.push(check.name);
}

if (stale.length > 0) {
  console.log(`\n🚨 Fonti ferme: ${stale.join(", ")}`);
  process.exit(1);
}
console.log("\n✅ Tutte le fonti sono aggiornate");
