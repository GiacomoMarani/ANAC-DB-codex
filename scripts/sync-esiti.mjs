// Aggiorna in Supabase, dai file mensili open data ANAC, gli esiti delle gare (esiti_lotti) e lo
// storico delle vincite (vincite_lotti → storico_vincite). Dai file mensili arrivano i dati del lotto (cig)
// e l'esito (aggiudicazioni). I vincitori si chiedono al cruscotto ANAC per elenco di CIG: il file mensile
// degli aggiudicatari in alcuni mesi è quasi vuoto (apr, lug e dic 2026).
// Carica i mesi degli ultimi 4 che mancano in esiti_caricamenti; un mese non pubblicato si riprova al giro dopo.
//
// Uso: node scripts/sync-esiti.mjs                      → mesi mancanti
//      node scripts/sync-esiti.mjs --mese 20261201      → ricarica un mese
//      ... --mese 20261201 --out DIR [--zip DIR]        → scrive i JSONL in DIR, senza toccare Supabase
import { spawn } from "node:child_process"
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { createClient } from "@supabase/supabase-js"
import { cercaVincitori } from "./lib/anac-vincitori.mjs"
import { SOGLIA_ESITI, SOGLIA_VINCITE, esitoUtile, nomiVincitori, rigaEsito } from "./lib/esiti-comune.mjs"

const arg = n => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : null }
const BASE = "https://dati.anticorruzione.it/opendata/download/dataset"
const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0" }
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** Scarica lo zip; false se ANAC non l'ha pubblicato (404). */
async function scarica(url, dest) {
  for (let t = 1; ; t++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15 * 60000) })
      if (r.status === 404) return false
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      await pipeline(Readable.fromWeb(r.body), createWriteStream(dest))
      if (readFileSync(dest).subarray(0, 2).toString() !== "PK") throw new Error("risposta non zip (blocco del sito ANAC?)")
      return true
    } catch (e) {
      if (t >= 4) throw new Error(`${url}: ${e.message}`)
      console.warn(`  tentativo ${t}: ${e.message}`)
      await sleep(10000 * t)
    }
  }
}

async function righe(zip, fn) {
  const p = spawn("unzip", ["-p", zip], { stdio: ["ignore", "pipe", "inherit"] })
  const fine = new Promise((ok, ko) => { p.on("error", ko); p.on("close", c => c === 0 ? ok() : ko(new Error(`unzip ${zip}: codice ${c}`))) })
  for await (const l of createInterface({ input: p.stdout, crlfDelay: Infinity })) if (l) fn(l)
  await fine
}

async function elabora(mese, zip) {
  const cig = new Map()
  await righe(zip.cig, l => {
    // Prefiltro sul testo: evita il parse dei lotti piccoli e degli affidamenti diretti sotto 500.000 €
    const imp = Number(l.match(/"importo_lotto":([\d.]+)/)?.[1] ?? 0)
    if (imp < SOGLIA_ESITI) return
    const diretto = l.includes('"tipo_scelta_contraente":"AFFIDAMENTO DIRETTO')
    if (diretto && imp < SOGLIA_VINCITE) return
    const o = JSON.parse(l)
    cig.set(o.cig, {
      diretto, importo: o.importo_lotto, cpv: o.cod_cpv ?? "", ente: o.denominazione_amministrazione_appaltante ?? "",
      delegata: o.DENOMINAZIONE_SA_DELEGATA ?? null, oggetto: o.oggetto_lotto || o.oggetto_gara || "",
    })
  })

  const esiti = new Map()
  await righe(zip.aggiudicazioni, l => {
    const o = JSON.parse(l)
    if (cig.has(o.cig) && o.esito === "AGGIUDICATA") esiti.set(o.cig, o)
  })

  const daCercare = [...esiti].filter(([id, e]) => cig.get(id).importo >= SOGLIA_VINCITE
    || (!cig.get(id).diretto && esitoUtile(e.ribasso_aggiudicazione, e.numero_offerte_ammesse))).map(([id]) => id)
  const vincitori = await cercaVincitori(daCercare)

  const pubblicato = `${mese.slice(0, 4)}-${mese.slice(4, 6)}-${mese.slice(6)}`
  const lotti = [], vincite = []
  for (const [id, e] of esiti) {
    const c = cig.get(id), v = vincitori.get(id) ?? new Map()
    const date = [e.data_comunicazione_esito, e.data_aggiudicazione_definitiva].map(d => d?.slice(0, 10)).filter(d => d && d >= "2019-01-01" && d <= pubblicato)
    const data = date[0] ?? pubblicato
    if (!c.diretto && esitoUtile(e.ribasso_aggiudicazione, e.numero_offerte_ammesse)) {
      lotti.push(rigaEsito({
        cig: id, ente: c.ente, delegata: c.delegata, cpv: c.cpv, oggetto: c.oggetto, importo_lotto: c.importo,
        importo_aggiudicazione: e.importo_aggiudicazione, ribasso: e.ribasso_aggiudicazione, offerte: e.numero_offerte_ammesse,
        criterio: e.criterio_aggiudicazione, data, vincitori: nomiVincitori(v),
      }))
    }
    if (c.importo >= SOGLIA_VINCITE) {
      for (const cf of v.keys()) vincite.push({ cig: id, cod_fisc: cf, stazione_appaltante: c.ente, cpv3: c.cpv.slice(0, 3), importo: c.importo, data })
    }
  }
  return { lotti, vincite }
}

async function aBlocchi(rows, n, fn) {
  for (let i = 0; i < rows.length; i += n) {
    for (let t = 1; ; t++) {
      const { error } = await fn(rows.slice(i, i + n))
      if (!error) break
      if (t >= 4) throw new Error(error.message)
      await sleep(2000 * t)
    }
  }
}

async function mesePubblicato(mese, dirZip) {
  const dir = dirZip ?? join(tmpdir(), `anac-${mese}`)
  mkdirSync(dir, { recursive: true })
  const zip = {}
  for (const t of ["cig", "aggiudicazioni"]) {
    zip[t] = join(dir, `${mese}-${t}.zip`)
    if (dirZip && existsSync(zip[t])) continue
    if (!(await scarica(`${BASE}/${t}/filesystem/${mese}-${t}_json.zip`, zip[t]))) return null
  }
  const r = await elabora(mese, zip)
  if (!dirZip) rmSync(dir, { recursive: true, force: true })
  return r
}

const ultimiMesi = () => [3, 2, 1, 0].map(k => {
  const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - k)
  return d.toISOString().slice(0, 10).replaceAll("-", "")
})

const out = arg("out")
if (out) {
  const mese = arg("mese")
  const r = await mesePubblicato(mese, arg("zip"))
  if (!r) throw new Error(`${mese}: non pubblicato`)
  mkdirSync(out, { recursive: true })
  for (const k of ["lotti", "vincite"]) writeFileSync(join(out, `${mese}-${k}.jsonl`), r[k].map(x => JSON.stringify(x)).join("\n") + "\n")
  console.log(`${mese}: ${r.lotti.length} esiti, ${r.vincite.length} vincite`)
} else {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  const { data, error } = await sb.from("esiti_caricamenti").select("mese")
  if (error) throw new Error(error.message)
  const fatti = new Set(data.map(x => x.mese))
  const mesi = arg("mese") ? [arg("mese")] : ultimiMesi().filter(m => !fatti.has(m))
  if (!mesi.length) console.log("Niente da caricare: tutti i mesi sono già presenti.")
  for (const mese of mesi) {
    const r = await mesePubblicato(mese, null)
    if (!r) { console.log(`${mese}: non ancora pubblicato da ANAC`); continue }
    if (!r.lotti.length || !r.vincite.length) throw new Error(`${mese}: file vuoti o formato cambiato`)
    await aBlocchi(r.lotti, 1000, b => sb.from("esiti_lotti").upsert(b))
    await aBlocchi(r.vincite, 1000, b => sb.from("vincite_lotti").upsert(b))
    await aBlocchi([...new Set(r.vincite.map(v => v.cod_fisc))], 300, b => sb.rpc("aggiorna_storico_vincite", { imprese: b }))
    const fine = await sb.from("esiti_caricamenti").upsert({ mese, esiti: r.lotti.length, vincite: r.vincite.length })
    if (fine.error) throw new Error(fine.error.message)
    console.log(`${mese}: ${r.lotti.length} esiti, ${r.vincite.length} vincite`)
  }
  // Nomi delle imprese per la ricerca per nome della profilazione (20261231010000_imprese_nomi.sql)
  const nomi = await sb.rpc("refresh_imprese_nomi")
  if (nomi.error) throw new Error("refresh_imprese_nomi: " + nomi.error.message)
}
