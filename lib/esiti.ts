// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
import "server-only"

/**
 * Come sono finite le gare di un ente (tabella public.esiti_lotti, aggiornata ogni mese da
 * scripts/sync-esiti.mjs). Il ribasso dichiarato da solo inganna: nei servizi tecnici spesso agisce
 * solo sul 35% del compenso. Perciò si confronta con il calo effettivo dell'importo.
 */

import { createAdminClient } from "@/lib/supabase/admin"

export type Regola = "intero" | "quota35" | "invariato" | "altro"

export interface Esito {
  cig: string
  oggetto: string | null
  importo: number
  ribasso: number
  /** Riduzione % dell'importo aggiudicato rispetto alla base; null se non calcolabile */
  calo: number | null
  offerte: number
  data: string
  vincitori: string | null
  regola: Regola
}

export interface GruppoEsiti { regola: Regola; gare: number; ribasso: number; min: number; max: number; calo: number | null; offerte: number }

export interface EsitiEnte {
  esiti: Esito[]
  gruppi: GruppoEsiti[]
  offerteMediana: number
  unaSolaOfferta: number
  dal: string
}

const MESI = 24
const MIN_ESITI = 5
const TOLLERANZA = 0.6

/** Come chiaveEnte in scripts/lib/esiti-comune.mjs. */
const chiaveEnte = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim()

export function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function regolaDi(ribasso: number, calo: number | null, divisione: string): Regola {
  if (calo == null) return "altro"
  if (Math.abs(calo) < 0.05) return "invariato"
  if (Math.abs(calo - ribasso) <= TOLLERANZA) return "intero"
  if (divisione === "71" && Math.abs(calo - ribasso * 0.35) <= TOLLERANZA) return "quota35"
  return "altro"
}

/** Esiti degli ultimi 24 mesi dell'ente (anche come centrale di committenza) nella stessa divisione CPV; null se meno di 5. */
export async function getEsitiEnte(stazione: string, divisione: string): Promise<EsitiEnte | null> {
  const chiave = chiaveEnte(stazione)
  const d = new Date()
  d.setMonth(d.getMonth() - MESI)
  const dal = d.toISOString().slice(0, 10)
  const { data, error } = await createAdminClient()
    .from("esiti_lotti")
    .select("cig,oggetto,importo_lotto,importo_aggiudicazione,ribasso,offerte,data,vincitori")
    .or(`ente_key.eq."${chiave}",centrale_key.eq."${chiave}"`)
    .eq("divisione", divisione)
    .gte("data", dal)
    .order("data", { ascending: false })
    .limit(1000)
  if (error) throw new Error("Lettura esiti: " + error.message)
  if (data.length < MIN_ESITI) return null

  const esiti: Esito[] = data.map(r => {
    const calo = r.importo_aggiudicazione ? (1 - r.importo_aggiudicazione / r.importo_lotto) * 100 : null
    return {
      cig: r.cig, oggetto: r.oggetto, importo: r.importo_lotto, ribasso: r.ribasso, calo, offerte: r.offerte,
      data: r.data, vincitori: r.vincitori, regola: regolaDi(r.ribasso, calo, divisione),
    }
  })
  const gruppi = (["quota35", "intero", "invariato", "altro"] as const).flatMap(regola => {
    const g = esiti.filter(e => e.regola === regola)
    if (!g.length) return []
    const ribassi = g.map(e => e.ribasso), cali = g.flatMap(e => e.calo ?? [])
    return [{
      regola, gare: g.length, ribasso: mediana(ribassi), min: Math.min(...ribassi), max: Math.max(...ribassi),
      calo: regola === "invariato" || !cali.length ? null : mediana(cali), offerte: mediana(g.map(e => e.offerte)),
    }]
  })
  return {
    esiti, gruppi, dal,
    offerteMediana: mediana(esiti.map(e => e.offerte)),
    unaSolaOfferta: Math.round((100 * esiti.filter(e => e.offerte === 1).length) / esiti.length),
  }
}
