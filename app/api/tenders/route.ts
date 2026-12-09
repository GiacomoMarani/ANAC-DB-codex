// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
/**
 * GET /api/tenders — Aggregatore multi-fonte
 *
 * Parametri:
 *   p        — pagina 0-based (default: 0)
 *   q        — ricerca full-text
 *   tipo     — goods | services | works
 *   importo  — fascia (< €40.000 | €40k – €150k | €150k – €1M | €1M – €5M | > €5M)
 *   scadenza — giorni alla scadenza (7 | 30 | 90)
 *   source   — fonte specifica: ted | anac | ita | sintel | mepa | start_toscana |
 *              halleyweb | place_vda | intercenter | sardegna | tuttogare |
 *              lazio_stella | estar | bolzano | digitalpa | abruzzo | net4market |
 *              acquedotto_fiora | empulia | soresa | efvg | intl |
 *              boamp | contracts_finder | grants_gov | ec_funding
 *              (può essere ripetuto più volte per multi-fonte)
 *   country  — filtro paese ISO: IT | FR | EU | US | GB | DE | ES | INTL
 *              (agisce su intl_tenders; TED e ITA/ANAC restano solo italiani)
 *
 * Fan-out per fonte:
 *   ted            → adapter TED Europa diretto (X-API-Key)
 *   anac           → adapter ANAC diretto (BDNCP Superset / Dremio)
 *   ita / (vuoto)  → ITA generico (tutte le sotto-fonti)
 *   altre chiavi   → ITA, filtrato client-side sul campo 'sources' (l'API ITA non
 *                    supporta un filtro server-side per fonte — vedi lib/sources/ita.ts).
 *                    NOTA: ITA aggrega anche 'ted' e 'pvl_anac' (= ANAC) al suo interno,
 *                    ma quelle due chiavi non sono esposte qui perché già coperte dagli
 *                    adapter diretti sopra (evita fonti duplicate/ridondanti in UI).
 */
import { NextRequest, NextResponse } from "next/server"
import { fetchTED }  from "@/lib/sources/ted"
import { fetchIta, fetchItaFromDB } from "@/lib/sources/ita"
import { fetchANAC, fetchAnacFromDB } from "@/lib/sources/anac"
import { fetchIntlFromDB, INTL_SOURCE_REVERSE } from "@/lib/sources/intl"
import type { SourceKey, SourceResult } from "@/lib/sources/types"

// Mappa fonte → valore raw del campo 'sources' di ITA (usato per il filtro client-side
// in fetchIta, l'API ITA non supporta un filtro server-side — vedi lib/sources/ita.ts)
const ITA_SOURCE_MAP: Partial<Record<SourceKey, string>> = {
  sintel:           "sintel",
  mepa:             "acquistinretepa",
  start_toscana:    "start_toscana",
  halleyweb:        "halleyweb",
  place_vda:        "place_vda",
  intercenter:      "intercenter",
  sardegna:         "sardegna",
  tuttogare:        "tuttogare",
  lazio_stella:     "lazio_stella",
  estar:            "estar",
  bolzano:          "bolzano",
  digitalpa:        "digitalpa",
  abruzzo:          "abruzzo",
  net4market:       "net4market",
  acquedotto_fiora: "acquedotto_fiora",
  empulia:          "empulia",
  soresa:           "soresa",
  efvg:             "efvg",
  esercito_difesa:  "esercito_difesa",
  jaggaer:          "jaggaer",
  arpa_piemonte:    "arpa_piemonte",
  cnr:              "cnr",
  metro_roma:       "metro_roma",
  comune_milano:    "comune_milano",
  // Nuove fonti scoperte via full sync (67K gare):
  pvl_anac:         "pvl_anac",
  acquistinretepa:  "acquistinretepa",
  portaletrasparenza: "portaletrasparenza",
  gdf_gov:          "gdf_gov",
  veneto_cf:        "veneto_cf",
  cultura:          "cultura",
  portaleappalti:   "portaleappalti",
  contracta:        "contracta",
  traspare:         "traspare",
  aulss4veneto:     "aulss4veneto",
  infoplus:         "infoplus",
  aslroma1:         "aslroma1",
  appaltiitalia:    "appaltiitalia",
  eni_proc:         "eni_proc",
  sisgap:           "sisgap",
  ita:              "",  // vuoto = tutte le sotto-fonti ITA, nessun filtro
  // anac: usa fetchANAC diretto
}

function getPublicationCutoff(value: string): Date | null {
  const match = value.trim().toLowerCase().match(/^(\d+)(h|d)?$/)
  if (!match) return null

  const amount = Number.parseInt(match[1], 10)
  const unit = match[2] ?? "d"
  if (!Number.isFinite(amount) || amount <= 0) return null

  const cutoff = new Date()
  if (unit === "h") {
    cutoff.setHours(cutoff.getHours() - amount)
  } else {
    cutoff.setDate(cutoff.getDate() - amount)
  }

  return cutoff
}

function isPublishedSince(value: string | null, cutoff: Date, now = new Date()): boolean {
  if (!value) return false
  const text = value.trim()

  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const dayStart = new Date(`${text}T00:00:00`).getTime()
    const dayEnd = new Date(`${text}T23:59:59.999`).getTime()
    return !Number.isNaN(dayStart) && !Number.isNaN(dayEnd) && dayEnd >= cutoff.getTime() && dayStart <= now.getTime()
  }

  const publishedAt = new Date(text).getTime()
  return !Number.isNaN(publishedAt) && publishedAt >= cutoff.getTime() && publishedAt <= now.getTime()
}

/** Codici CPV a 8 cifre presenti nel campo (ITA: "90481000-2, 45000000-7", TED: "45453000"). */
function extractCpvCodes(value: string | null): string[] {
  return (value ?? "").match(/\d{8}/g) ?? []
}

/** "45000000-7" → "45", "45210000" → "4521": prefisso significativo per il match gerarchico. */
function normalizeCpvPrefix(value: string): string {
  const digits = value.replace(/[^0-9]/g, "").slice(0, 8)
  const trimmed = digits.replace(/0+$/, "")
  return trimmed.length >= 2 ? trimmed : digits.slice(0, 2)
}

async function resolveSource(
  key: SourceKey,
  commonParams: Parameters<typeof fetchIta>[0] & { cpv?: string },
  tedKey: string,
): Promise<SourceResult> {
  try {
    // Le fonti INTL non hanno codici CPV (solo settori testuali): con filtro CPV non possono matchare
    if (commonParams.cpv && (key === "intl" || INTL_SOURCE_REVERSE[key] !== undefined)) {
      return { items: [], total: 0, source: key }
    }

    if (key === "ted") {
      return await fetchTED({ ...commonParams, country: commonParams.country }, tedKey)
    }

    if (key === "anac") {
      const dbResult = await fetchAnacFromDB({
        q:             commonParams.q,
        page:          commonParams.page,
        pageSize:      commonParams.pageSize ?? 10,
        tipo:          commonParams.tipo,
        importo:       commonParams.importo,
        scadenza:      commonParams.scadenza,
        pubblicazione: commonParams.pubblicazione,
        country:       commonParams.country,
        cpv:           commonParams.cpv,
      })
      if (dbResult) return dbResult

      return await fetchANAC({
        q:        commonParams.q,
        page:     commonParams.page,
        pageSize: commonParams.pageSize ?? 10,
        tipo:     commonParams.tipo,
        importo:  commonParams.importo,
        pubblicazione: commonParams.pubblicazione,
        inCorso:  true,   // usa BANDI_IN_CORSO (ds 81) — già filtrati per bandi aperti
      })
    }

    // ── Fonti esterne (intl_tenders): boamp, contracts-finder, grants.gov, ec.europa.eu, RSS ──
    if (key === "intl") {
      // Meta-source: tutti i bandi INTL, senza filtro sotto-fonte
      const result = await fetchIntlFromDB({
        q:            commonParams.q,
        page:         commonParams.page,
        pageSize:     commonParams.pageSize ?? 10,
        importo:      commonParams.importo,
        scadenza:     commonParams.scadenza,
        pubblicazione: commonParams.pubblicazione,
        country:      commonParams.country,
      })
      return result ?? { items: [], total: 0, source: "intl" }
    }

    const intlSubSource = INTL_SOURCE_REVERSE[key]
    if (intlSubSource !== undefined) {
      // Sotto-fonte specifica: es. boamp → WHERE source = 'boamp'
      const result = await fetchIntlFromDB({
        q:            commonParams.q,
        page:         commonParams.page,
        pageSize:     commonParams.pageSize ?? 10,
        importo:      commonParams.importo,
        scadenza:     commonParams.scadenza,
        pubblicazione: commonParams.pubblicazione,
        country:      commonParams.country,
        subSource:    intlSubSource,
      }, key)
      return result ?? { items: [], total: 0, source: key }
    }

    const itaSrc = ITA_SOURCE_MAP[key]
    if (itaSrc !== undefined) {
      // Try DB first (instant SQL query), fall back to API multi-page scan
      const dbResult = await fetchItaFromDB({ ...commonParams, source: itaSrc || undefined }, key)
      if (dbResult) return dbResult
      return await fetchIta({ ...commonParams, source: itaSrc || undefined }, key)
    }

    // Fonte sconosciuta → try DB, then fallback ITA generico
    const dbResult = await fetchItaFromDB(commonParams, "ita")
    if (dbResult) return dbResult
    return await fetchIta(commonParams, "ita")
  } catch (err) {
    return {
      items:  [],
      total:  0,
      source: key,
      error:  err instanceof Error ? err.message : String(err),
    }
  }
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams

  const page     = Math.max(0, parseInt(sp.get("p") ?? "0", 10) || 0)
  const q        = sp.get("q") ?? undefined
  const tipo     = sp.get("tipo") ?? undefined
  const importo  = sp.get("importo") ?? undefined
  const scadenza = sp.get("scadenza") ?? undefined
  const pubblicazione = sp.get("pubblicazione") ?? undefined
  const cpvRaw   = sp.get("cpv")?.trim()
  const cpv      = cpvRaw && /\d{2}/.test(cpvRaw) ? normalizeCpvPrefix(cpvRaw) : undefined
  const country  = sp.get("country") ?? undefined

  // Multi-valore: ?source=ted&source=ita
  const rawSources = sp.getAll("source")
  const sources: SourceKey[] = rawSources.length > 0
    ? (rawSources as SourceKey[])
    : ["ted", "ita", "intl"] // default: TED + ITA + INTL (aggregazione reale multi-fonte)

  const tedKey = process.env.TED_API_KEY ?? ""

  const commonParams = { q, page, importo, scadenza, tipo, pubblicazione, country, cpv }

  // Fan-out parallelo su tutte le fonti richieste
  const results = await Promise.all(
    sources.map(src => resolveSource(src, commonParams, tedKey)),
  )

  // Merge risultati (interleaved per fonte se multi-fonte, altrimenti lineare)
  let allItems = results.flatMap(r => r.items)
  let totalItems = results.reduce((acc, r) => acc + r.total, 0)
  const errors = results.filter(r => r.error).map(r => ({ source: r.source, error: r.error }))

  // De-duplication leggera per oggetto simile (stesso cig se disponibile)
  const seen = new Set<string>()
  allItems = allItems.filter(item => {
    const key = item.cig ?? item.id
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  // I filtri sono applicati lato fonte (DB / TED query). I post-filtri qui sotto sono
  // solo una rete di sicurezza per i fallback API: il totale viene ridotto degli
  // elementi scartati, mai sostituito con il conteggio della singola pagina
  // (altrimenti la paginazione si "chiude" a 1-2 pagine).
  const beforePostFilter = allItems.length

  // Rimuovi gare con scadenza già passata
  const today = new Date().toISOString().slice(0, 10)
  allItems = allItems.filter(item => {
    if (!item.data_scadenza) return true          // senza scadenza → tieni
    return item.data_scadenza >= today            // confronto YYYY-MM-DD
  })

  // Filtra per scadenza massima (giorni dalla scadenza)
  if (scadenza) {
    const maxDays = parseInt(scadenza, 10)
    if (Number.isFinite(maxDays) && maxDays > 0) {
      const cutoffDate = new Date()
      cutoffDate.setDate(cutoffDate.getDate() + maxDays)
      const cutoffStr = cutoffDate.toISOString().slice(0, 10)
      allItems = allItems.filter(item => {
        if (!item.data_scadenza) return true // senza scadenza → tieni
        return item.data_scadenza <= cutoffStr
      })
    }
  }

  const publicationCutoff = pubblicazione ? getPublicationCutoff(pubblicazione) : null
  if (publicationCutoff) {
    allItems = allItems.filter(item => isPublishedSince(item.data_pubblicazione, publicationCutoff))
  }

  // Filtro CPV — prefix-match su uno qualsiasi dei codici a 8 cifre dell'elemento
  if (cpv) {
    allItems = allItems.filter(item => {
      const codes = extractCpvCodes(item.descrizione_cpv)
      // ANAC espone solo la descrizione testuale del CPV: già filtrata lato DB
      if (codes.length === 0) return item.sources === "anac"
      return codes.some(code => code.startsWith(cpv))
    })
  }

  totalItems = Math.max(allItems.length, totalItems - (beforePostFilter - allItems.length))

  // Ordinamento: prima bandi con scadenza (dalla più vicina), poi quelli senza
  allItems.sort((a, b) => {
    const aHas = !!a.data_scadenza
    const bHas = !!b.data_scadenza
    // Entrambi hanno scadenza → ordina per scadenza crescente (più vicina prima)
    if (aHas && bHas) return a.data_scadenza!.localeCompare(b.data_scadenza!)
    // Solo uno ha scadenza → quello con scadenza va prima
    if (aHas !== bHas) return aHas ? -1 : 1
    // Nessuno ha scadenza → ordina per data pubblicazione decrescente (più recente prima)
    return (b.data_pubblicazione ?? "").localeCompare(a.data_pubblicazione ?? "")
  })

  return NextResponse.json(
    {
      items:   allItems,
      total:   totalItems,
      sources: results.map(r => ({ source: r.source, count: r.items.length, error: r.error })),
      ...(errors.length > 0 ? { errors } : {}),
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
      },
    },
  )
}
