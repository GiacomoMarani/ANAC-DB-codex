// Caricamento iniziale (una volta sola) di esiti_lotti, vincite_lotti e storico_vincite.
// Unisce l'archivio locale (data/*.sqlite, lotti 2021-2025) e i JSONL mensili di sync-esiti.mjs --out.
// Uso: node scripts/load-esiti-storico.mjs --mesi DIR --out FILE   → scrive gli esiti in un JSONL, senza Supabase
//      node --env-file=.env.local scripts/load-esiti-storico.mjs --mesi DIR   → carica in Supabase
import { createReadStream, createWriteStream, readdirSync } from "node:fs"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { createClient } from "@supabase/supabase-js"
import Database from "better-sqlite3"
import { SOGLIA_ESITI, SOGLIA_VINCITE, nomiVincitori, rigaEsito } from "./lib/esiti-comune.mjs"

const arg = n => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : null }
const DATA = join(import.meta.dirname, "..", "data")
const anni = readdirSync(DATA).filter(f => /^anac_\d{4}\.sqlite$/.test(f)).sort()

const db = new Database(join(DATA, "cig_2021_2025.sqlite"), { readonly: true })
db.exec(`ATTACH '${join(DATA, "esiti.sqlite").replace(/'/g, "''")}' AS e`)
const oggi = new Date().toISOString().slice(0, 10)
const valida = d => d && d >= "2019-01-01" && d <= oggi

const lotti = new Map()
for (const r of db.prepare(`
  SELECT c.cig, c.denominazione_amministrazione_appaltante ente, c.denominazione_sa_delegata delegata, c.cod_cpv cpv,
    coalesce(c.oggetto_lotto, c.oggetto_gara, '') oggetto, c.importo_lotto, x.importo_aggiudicazione, x.ribasso,
    x.offerte_ammesse offerte, x.criterio, x.data_comunicazione dc, x.data_aggiudicazione da, c.data_pubblicazione dp
  FROM cig c JOIN e.esiti x USING (cig)
  WHERE c.importo_lotto >= ${SOGLIA_ESITI} AND x.offerte_ammesse > 0 AND x.ribasso > 0 AND x.ribasso <= 100
    AND x.esito = 'AGGIUDICATA' AND c.tipo_scelta_contraente NOT LIKE 'AFFIDAMENTO DIRETTO%'`).iterate()) {
  const data = [r.dc, r.da, r.dp].find(valida)
  if (data) lotti.set(r.cig, { ...r, ente: r.ente ?? "", cpv: r.cpv ?? "", data })
}
db.close()

const vincitori = new Map(), vincite = new Map()
for (const f of anni) {
  const a = new Database(join(DATA, f), { readonly: true })
  for (const r of a.prepare(`SELECT cig, cod_fisc, denominazione, coalesce(stazione_appaltante, '') sa, coalesce(substr(cod_cpv, 1, 3), '') cpv3,
      coalesce(importo_lotto, importo_aggiudicazione, 0) imp, data_aggiudicazione d FROM aggiudicatari`).iterate()) {
    if (lotti.has(r.cig)) {
      if (!vincitori.has(r.cig)) vincitori.set(r.cig, new Map())
      vincitori.get(r.cig).set(r.cod_fisc, r.denominazione)
    }
    if (r.imp >= SOGLIA_VINCITE) vincite.set(r.cod_fisc + r.cig, { cig: r.cig, cod_fisc: r.cod_fisc, stazione_appaltante: r.sa, cpv3: r.cpv3, importo: r.imp, data: r.d <= oggi ? r.d : null })
  }
  a.close()
}
for (const [cig, r] of lotti) lotti.set(cig, rigaEsito({ ...r, vincitori: nomiVincitori(vincitori.get(cig) ?? []) }))
console.log(`archivio: ${lotti.size} esiti, ${vincite.size} vincite`)

const mesi = []
for (const f of readdirSync(arg("mesi")).sort()) {
  const [, mese, tipo] = f.match(/^(\d{8})-(lotti|vincite)\.jsonl$/) ?? []
  if (!mese) continue
  let n = 0
  for await (const l of createInterface({ input: createReadStream(join(arg("mesi"), f)) })) {
    if (!l) continue
    const r = JSON.parse(l); n++
    if (tipo === "lotti") lotti.set(r.cig, r)
    else vincite.set(r.cod_fisc + r.cig, r)
  }
  let m = mesi.find(x => x.mese === mese)
  if (!m) mesi.push(m = { mese, esiti: 0, vincite: 0 })
  m[tipo === "lotti" ? "esiti" : "vincite"] = n
}
console.log(`con i mesi ${mesi.map(m => m.mese).join(", ")}: ${lotti.size} esiti, ${vincite.size} vincite`)

if (arg("out")) {
  const w = createWriteStream(arg("out"))
  for (const r of lotti.values()) w.write(JSON.stringify(r) + "\n")
  await new Promise(ok => w.end(ok))
} else {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  const carica = async (nome, rows, n, fn) => {
    for (let i = 0; i < rows.length; i += n) {
      for (let t = 1; ; t++) {
        const { error } = await fn(rows.slice(i, i + n))
        if (!error) break
        if (t >= 4) throw new Error(`${nome} ${i}: ${error.message}`)
        await new Promise(r => setTimeout(r, 2000 * t))
      }
    }
    console.log(`${nome}: ${rows.length}`)
  }
  await carica("esiti_lotti", [...lotti.values()], 2000, b => sb.from("esiti_lotti").upsert(b))
  await carica("vincite_lotti", [...vincite.values()], 2000, b => sb.from("vincite_lotti").upsert(b))
  await carica("storico_vincite (imprese)", [...new Set([...vincite.values()].map(v => v.cod_fisc))], 500, b => sb.rpc("aggiorna_storico_vincite", { imprese: b }))
  await carica("esiti_caricamenti", mesi, 100, b => sb.from("esiti_caricamenti").upsert(b))
}
