// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
import "server-only"

/**
 * Lotti da 500.000 € in su vinti da un'impresa (public.vincite_lotti, ANAC 2019-oggi, aggiornata
 * ogni mese da scripts/sync-esiti.mjs). Titolo e importo aggiudicato arrivano da esiti_lotti, dove
 * c'è l'esito; altrimenti l'importo è la base di gara. condiviso = il lotto ha più vincitori.
 */

import { createAdminClient } from "@/lib/supabase/admin"

const PAGINA = 1000
const CIG_PER_QUERY = 200

export async function getVincite(codFisc: string) {
  const sb = createAdminClient()
  const vincite: { cig: string; cpv3: string; importo: number; data: string | null }[] = []
  for (let da = 0; ; da += PAGINA) {
    const { data, error } = await sb.from("vincite_lotti").select("cig,cpv3,importo,data")
      .eq("cod_fisc", codFisc).order("cig").range(da, da + PAGINA - 1)
    if (error) throw new Error("Lettura vincite: " + error.message)
    vincite.push(...data)
    if (data.length < PAGINA) break
  }

  const blocchi = Array.from({ length: Math.ceil(vincite.length / CIG_PER_QUERY) }, (_, i) =>
    vincite.slice(i * CIG_PER_QUERY, (i + 1) * CIG_PER_QUERY).map(v => v.cig))
  const esiti = new Map((await Promise.all(blocchi.map(async cig => {
    const { data, error } = await sb.from("esiti_lotti").select("cig,oggetto,importo_aggiudicazione").in("cig", cig)
    if (error) throw new Error("Lettura esiti: " + error.message)
    return data
  }))).flat().map(e => [e.cig, e]))

  const vincitori = new Map<string, number>()
  await Promise.all(blocchi.map(async cig => {
    for (let da = 0; ; da += PAGINA) {
      const { data, error } = await sb.from("vincite_lotti").select("cig").in("cig", cig)
        .order("cig").order("cod_fisc").range(da, da + PAGINA - 1)
      if (error) throw new Error("Lettura vincitori: " + error.message)
      for (const v of data) vincitori.set(v.cig, (vincitori.get(v.cig) ?? 0) + 1)
      if (data.length < PAGINA) break
    }
  }))

  return vincite.map(v => ({
    codice_fiscale: codFisc,
    denominazione: null,
    cig: v.cig,
    importo_aggiudicazione: esiti.get(v.cig)?.importo_aggiudicazione ?? v.importo,
    data_aggiudicazione: v.data,
    codice_cpv: v.cpv3 ? v.cpv3.padEnd(8, "0") : null,
    descrizione_cpv: null,
    oggetto_gara: esiti.get(v.cig)?.oggetto ?? null,
    provincia: null,
    ruolo: null,
    source: "sqlite_storico" as const,
    condiviso: (vincitori.get(v.cig) ?? 0) > 1,
  }))
}
