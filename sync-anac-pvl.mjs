/**
 * sync-anac-pvl.mjs
 *
 * Sincronizza i bandi attivi da ANAC PVL -> Supabase.
 * SOSTITUTO di sync-anac.mjs + sync-anac-uuid.mjs.
 *
 * VANTAGGI rispetto a sync-anac.mjs (Playwright/Superset):
 *   - Nessun Playwright / browser headless necessario
 *   - Funziona da qualsiasi cloud (Vercel, GitHub Actions, ecc.)
 *   - Include data_scadenza_offerta (Superset non ce l'ha)
 *   - Include UUID (anac_id_avviso) nativamente (elimina sync-anac-uuid.mjs)
 *   - Filtra solo bandi con scadenza offerte futura (davvero biddabili)
 *
 * LOGICA:
 *   1. fetch paginato su PVL API (codiceScheda=4, bandi di gara)
 *   2. Estrae CIG + dati dai template annidati (SEZ. A/B/C)
 *   3. FILTRA: solo bandi con scadenza >= oggi (o senza scadenza)
 *   4. Upsert su Supabase (per CIG, no duplicati)
 *   5. Bandi in Supabase che NON sono piu su PVL -> marcati "closed"
 *
 * USO:
 *   node sync-anac-pvl.mjs                  -> sync completo
 *   node sync-anac-pvl.mjs --limit 500      -> solo i primi 500 CIG (test)
 *   node sync-anac-pvl.mjs --query "scuola" -> solo bandi con "scuola"
 *
 * SCHEDULAZIONE:
 *   GitHub Actions cron: ogni 6 ore
 *   Windows Task Scheduler: come prima
 */

import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

// -- Carica .env.local --

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadEnv() {
  try {
    const envPath = resolve(__dirname, ".env.local");
    const content = readFileSync(envPath, "utf-8");
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (!process.env[key]) process.env[key] = val;
    }
  } catch {
    // .env.local non trovato
  }
}

loadEnv();

// -- Config --

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Mancano NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const PVL_API = "https://pubblicitalegale.anticorruzione.it/api/v0/avvisi";
const PAGE_SIZE = 100;

// Da dic 2026 la PVL API richiede dataPubblicazioneStart/End (formato dd/MM/yyyy).
// Finestra: avvisi pubblicati negli ultimi 365 giorni.
function fmtPVLDate(d) {
  return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
}
const PUB_END = fmtPVLDate(new Date());
const PUB_START = fmtPVLDate(new Date(Date.now() - 365 * 24 * 3600 * 1000));

// -- CLI args --

const args = process.argv.slice(2);
function getArg(name) {
  const idx = args.indexOf("--" + name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

const MAX_CIGS = getArg("limit") ? parseInt(getArg("limit"), 10) : Infinity;
const SEARCH_QUERY = getArg("query") || null;

// Data odierna per filtrare bandi con scadenza passata
const TODAY = new Date().toISOString().split("T")[0]; // "YYYY-MM-DD"

// -- PVL Template Parser --

function extractFromPVL(avviso) {
  const records = [];
  const uuid = avviso.idAvviso;
  const dataPub = avviso.dataPubblicazione;
  const dataScad = avviso.dataScadenza;

  const tpls = avviso.templates || avviso.template || [];
  for (const tpl of tpls) {
    const t = tpl.template || tpl;
    const metadata = t.metadata || {};
    const sections = t.sections || [];

    let stazione = null;
    let tipoProcedura = null;

    for (const sec of sections) {
      // SEZ. A - Committente
      if (sec.fields && sec.fields.soggetti_sa) {
        const sa = sec.fields.soggetti_sa[0];
        if (sa && sa.denominazione_amministrazione) {
          stazione = sa.denominazione_amministrazione;
        }
      }

      // SEZ. B - Dati Generali
      if (sec.fields && sec.fields.tipo_procedura_aggiudicazione) {
        tipoProcedura = sec.fields.tipo_procedura_aggiudicazione;
      }

      // SEZ. C - Oggetto (contiene i lotti con CIG)
      if (sec.items) {
        for (const item of sec.items) {
          if (!item.cig) continue;

          records.push({
            cig: item.cig,
            uuid,
            dataPubblicazione: dataPub,
            dataScadenza: item.termine_ricezione || dataScad,
            oggetto: item.descrizione || metadata.descrizione || null,
            importo: item.valore_complessivo_stimato != null ? item.valore_complessivo_stimato : null,
            cpv: item.cpv || null,
            natura: item.natura_principale || null,
            luogo: item.luogo_nuts || item.luogo_istat || null,
            stazione,
            tipoProcedura,
          });
        }
      }
    }
  }

  return records;
}

/**
 * Filtra: solo bandi con scadenza offerte futura (>= oggi) o senza scadenza.
 * I bandi con scadenza passata sono in fase valutazione, non piu biddabili.
 */
function isStillBiddable(rec) {
  if (!rec.dataScadenza) return true; // senza scadenza = includi
  const scad = rec.dataScadenza.split("T")[0];
  return scad >= TODAY;
}

// -- Mapping PVL -> Supabase --

function trunc(val, max) {
  if (max === undefined) max = 3990;
  if (!val || typeof val !== "string") return val || null;
  return val.length > max ? val.slice(0, max) + "..." : val;
}

const NATURA_MAP = {
  Servizi: "SERVIZI",
  Lavori: "LAVORI",
  Forniture: "FORNITURE",
};

function mapToSupabase(rec) {
  // slice(0, 10): tiene solo YYYY-MM-DD (alcuni avvisi hanno "2026-12-14-03:00")
  const dataPub = rec.dataPubblicazione
    ? rec.dataPubblicazione.slice(0, 10)
    : null;

  const dataScad = rec.dataScadenza
    ? rec.dataScadenza.slice(0, 10)
    : null;

  const luogo = rec.luogo ? trunc(rec.luogo, 95) : null;

  return {
    cig: rec.cig,
    oggetto_gara: trunc(rec.oggetto),
    importo_lotto: typeof rec.importo === "number" ? rec.importo : null,
    oggetto_principale_contratto: NATURA_MAP[rec.natura] || trunc(rec.natura, 490),
    stato: "active",
    provincia: luogo,
    data_pubblicazione: dataPub,
    data_scadenza_offerta: dataScad,
    sezione_regionale: luogo,
    descrizione_cpv: trunc(rec.cpv, 990),
    denominazione_amministrazione_appaltante: trunc(rec.stazione, 3990),
    anac_id_avviso: rec.uuid,
    esito: null,
  };
}

// -- Fetch PVL con retry --

async function fetchPVLPage(page, retries) {
  if (retries === undefined) retries = 3;
  let url = PVL_API + "?page=" + page + "&size=" + PAGE_SIZE + "&codiceScheda=4&sortField=dataPubblicazione&sortDirection=desc"
    + "&dataPubblicazioneStart=" + encodeURIComponent(PUB_START) + "&dataPubblicazioneEnd=" + encodeURIComponent(PUB_END);
  if (SEARCH_QUERY) {
    url += "&keywords=" + encodeURIComponent(SEARCH_QUERY);
  }

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(30000),
      });

      if (!res.ok) {
        throw new Error("HTTP " + res.status);
      }

      return await res.json();
    } catch (e) {
      if (attempt === retries) throw e;
      const wait = attempt * 2000;
      console.warn("  [!] Tentativo " + attempt + "/" + retries + " fallito: " + e.message + " -- attesa " + (wait / 1000) + "s");
      await new Promise(function(r) { setTimeout(r, wait); });
    }
  }
}

// -- Upsert su Supabase (a blocchi da 100) --

async function upsertRecords(records) {
  let ok = 0;
  for (let i = 0; i < records.length; i += 100) {
    const batch = records.slice(i, i + 100);
    const { error } = await supabase
      .from("cig")
      .upsert(batch, { onConflict: "cig", ignoreDuplicates: false });
    if (error) {
      console.error("\n  Errore scrittura batch:", error.message);
    } else {
      ok += batch.length;
    }
  }
  return ok;
}

// Dopo questo numero di pagine fallite di fila l'API e' considerata giu'
const MAX_CONSECUTIVE_FAILURES = 5;

// -- Main --

async function main() {
  const startTime = Date.now();
  const today = new Date().toLocaleDateString("it-IT");

  console.log("======================================================================");
  console.log("  ANAC PVL -> Supabase Sync -- Bandi con scadenza aperta");
  console.log("  " + today + " -- Filtro scadenza >= " + TODAY);
  console.log("======================================================================");
  console.log("  Fonte: pubblicitalegale.anticorruzione.it (API REST)");
  console.log("  Nessun Playwright / browser necessario");
  console.log("  Filtro: solo bandi con scadenza offerte >= oggi (o senza scadenza)");
  if (SEARCH_QUERY) console.log("  Query: \"" + SEARCH_QUERY + "\"");
  if (MAX_CIGS < Infinity) console.log("  Limite: " + MAX_CIGS + " CIG");
  console.log("");

  // 1. Prima pagina
  console.log("[1] Connessione PVL API...");
  const firstPage = await fetchPVLPage(0);
  const totalAvvisi = firstPage.totalElements || 0;
  const totalPages = firstPage.totalPages || 0;
  console.log("OK - Connessione stabilita");
  console.log("Totale avvisi PVL (tutti): " + totalAvvisi.toLocaleString("it-IT") + " (" + totalPages + " pagine)\n");

  // 2. Scarica e filtra
  const allCigs = new Set();
  const allRecords = [];
  let totalAvvisiProcessed = 0;
  let totalSkippedExpired = 0;
  let totalUpserted = 0;
  let failedPages = 0;
  let consecutiveFailures = 0;
  const failedIdx = [];
  let apiDown = false;

  // Estrae i CIG biddabili di una pagina, li scrive e restituisce quanti avvisi conteneva
  async function processPage(content) {
    totalAvvisiProcessed += content.length;
    const pageRecords = [];
    for (const avviso of content) {
      const extracted = extractFromPVL(avviso);
      for (const rec of extracted) {
        if (!allCigs.has(rec.cig) && allCigs.size < MAX_CIGS) {
          if (isStillBiddable(rec)) {
            allCigs.add(rec.cig);
            pageRecords.push(mapToSupabase(rec));
          } else {
            totalSkippedExpired++;
          }
        }
      }
    }
    totalUpserted += await upsertRecords(pageRecords);
    return content.length;
  }

  // Prima pagina
  for (const avviso of firstPage.content || []) {
    const extracted = extractFromPVL(avviso);
    for (const rec of extracted) {
      if (!allCigs.has(rec.cig)) {
        if (isStillBiddable(rec)) {
          allCigs.add(rec.cig);
          allRecords.push(mapToSupabase(rec));
        } else {
          totalSkippedExpired++;
        }
      }
    }
  }
  totalAvvisiProcessed += (firstPage.content || []).length;
  // Scrive subito: se il run viene interrotto, le pagine gia' lette restano salvate
  totalUpserted += await upsertRecords(allRecords);
  process.stdout.write("  Pagina 1/" + totalPages + " -- " + allCigs.size + " CIG biddabili");

  // Paginazione
  for (let p = 1; p < totalPages; p++) {
    if (allCigs.size >= MAX_CIGS) {
      console.log("\n  Limite " + MAX_CIGS + " CIG raggiunto, fermo alla pagina " + p + ".");
      break;
    }

    try {
      const data = await fetchPVLPage(p);
      const content = data && data.content ? data.content : [];
      consecutiveFailures = 0;
      await processPage(content);

      process.stdout.write("\r  Pagina " + (p + 1) + "/" + totalPages + " -- " + allCigs.size + " CIG biddabili (" + totalSkippedExpired + " scaduti)    ");

      if (content.length < PAGE_SIZE) break;

      await new Promise(function(r) { setTimeout(r, 300); });
    } catch (e) {
      console.error("\n  Errore pagina " + (p + 1) + ": " + e.message);
      failedPages++;
      failedIdx.push(p);
      consecutiveFailures++;
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        console.error("  [!] " + consecutiveFailures + " pagine fallite di fila: API PVL non disponibile, interrompo la lettura.");
        failedPages += totalPages - p - 1;
        apiDown = true;
        break;
      }
      await new Promise(function(r) { setTimeout(r, 2000); });
    }
  }

  // Secondo passaggio sulle pagine fallite (di solito timeout momentanei dell'API).
  // Si rilegge anche la pagina successiva: nel frattempo nuovi avvisi possono aver
  // spostato in avanti il contenuto (ordinamento per data pubblicazione desc).
  if (failedIdx.length > 0 && !apiDown) {
    console.log("\n\n  Riprovo " + failedIdx.length + " pagine fallite tra 30s...");
    await new Promise(function(r) { setTimeout(r, 30000); });
    for (const p of failedIdx) {
      try {
        await processPage((await fetchPVLPage(p)).content || []);
        if (p + 1 < totalPages) await processPage((await fetchPVLPage(p + 1)).content || []);
        failedPages--;
        console.log("  Pagina " + (p + 1) + " recuperata");
      } catch (e) {
        console.error("  Pagina " + (p + 1) + " ancora non leggibile: " + e.message);
      }
    }
  }

  console.log("\n\nTotale: " + totalAvvisiProcessed + " avvisi processati");
  console.log("  -> " + allCigs.size + " CIG con scadenza aperta (importati)");
  console.log("  -> " + totalSkippedExpired + " CIG con scadenza passata (scartati)");

  // 3. Upsert su Supabase
  // (la scrittura avviene pagina per pagina durante la lettura)
  console.log("\n[3] Scrittura su Supabase...");
  console.log("  " + totalUpserted + "/" + allCigs.size + " bandi scritti");
  if (failedPages > 0) console.log("  [!] Pagine non lette: " + failedPages);

  // 4. Chiudi i bandi scaduti
  console.log("\n[4] Pulizia bandi scaduti...");

  // Con pagine non lette i loro bandi mancano da allCigs: la pulizia globale
  // li chiuderebbe per errore, quindi si usa solo quella per data.
  if (allCigs.size === 0 || MAX_CIGS < Infinity || SEARCH_QUERY || failedPages > 0) {
    console.log("  [!] Sync parziale o nessun bando scaricato -- pulizia globale SALTATA per sicurezza.");
    const todayStr = new Date().toISOString().slice(0, 10);
    const { error: expErr } = await supabase
      .from("cig")
      .update({ stato: "closed" })
      .eq("stato", "active")
      .lt("data_scadenza_offerta", todayStr);
    if (!expErr) {
      console.log("  Pulizia bandi con data_scadenza_offerta passata eseguita.");
    }
  } else {
    let allActive = [];
    let from = 0;
    const pageSize = 1000;
    while (true) {
      const { data: batch, error: fetchErr } = await supabase
        .from("cig")
        .select("cig")
        .eq("stato", "active")
        .range(from, from + pageSize - 1);

      if (fetchErr) {
        console.error("  Errore lettura Supabase:", fetchErr.message);
        break;
      }
      if (!batch || batch.length === 0) break;
      allActive.push(...batch);
      from += batch.length;
      if (batch.length < pageSize) break;
    }

    if (allActive.length > 0) {
      const stale = allActive.filter(function(r) { return !allCigs.has(r.cig); }).map(function(r) { return r.cig; });

      if (stale.length > 0) {
        for (let i = 0; i < stale.length; i += 100) {
          const batch = stale.slice(i, i + 100);
          const { error: updateErr } = await supabase
            .from("cig")
            .update({ stato: "closed" })
            .in("cig", batch);

          if (updateErr) {
            console.error("  Errore chiusura batch:", updateErr.message);
          }
        }
        console.log("  " + stale.length + " bandi non piu attivi -> stato \"closed\"");
      } else {
        console.log("  Nessun bando scaduto da chiudere");
      }
    }
  }

  // 5. Elimina fisicamente i bandi scaduti (garbage collection)
  console.log("\n[5] Eliminazione fisica bandi scaduti...");
  const todayGC = new Date().toISOString().split("T")[0];

  const { count: cigDel } = await supabase
    .from("cig")
    .delete({ count: "exact" })
    .lt("data_scadenza_offerta", todayGC)
    .not("data_scadenza_offerta", "is", null);
  console.log("  CIG eliminati:        " + (cigDel ?? 0));

  const { count: itaDel } = await supabase
    .from("ita_tenders")
    .delete({ count: "exact" })
    .lt("data_scadenza", todayGC)
    .not("data_scadenza", "is", null);
  console.log("  ita_tenders eliminati: " + (itaDel ?? 0));

  // 6. Riepilogo
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log("\n======================================================================");
  console.log("  SINCRONIZZAZIONE COMPLETATA");
  console.log("======================================================================");
  console.log("  Fonte:                PVL API (no Playwright)");
  console.log("  Avvisi processati:    " + totalAvvisiProcessed);
  console.log("  CIG biddabili:        " + allCigs.size);
  console.log("  CIG scaduti:          " + totalSkippedExpired + " (scartati)");
  console.log("  Aggiornati Supabase:  " + totalUpserted);
  console.log("  Cleanup CIG:          " + (cigDel ?? 0) + " eliminati");
  console.log("  Cleanup ita_tenders:  " + (itaDel ?? 0) + " eliminati");
  console.log("  UUID inclusi:         si (anac_id_avviso)");
  console.log("  Scadenze incluse:     si (data_scadenza_offerta)");
  console.log("  Pagine non lette:     " + failedPages);
  console.log("  Tempo totale:         " + elapsed + "s");
  console.log("======================================================================");

  // Run incompleto: esce con errore cosi' il workflow risulta fallito
  if (failedPages > 0) process.exit(1);
}

main().catch(function(err) {
  console.error("\nErrore fatale:", err.message);
  process.exit(1);
});
