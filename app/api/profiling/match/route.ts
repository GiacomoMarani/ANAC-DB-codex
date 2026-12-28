// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
import { NextResponse } from "next/server"
import { isActiveTender } from "@/lib/utils/tenderLogic"

/**
 * POST /api/profiling/match
 *
 * Matching bandi — riceve i codici CPV del profilo (e, facoltativo, gli enti già vinti in `stazioni`)
 * e restituisce i bandi attivi compatibili dalle tabelle `cig` e `ita_tenders`.
 *
 * Il confronto è per gruppo CPV (prefisso a 2-3 cifre) su `cig.cpv_code` e `ita_tenders.codice_cpv`.
 * I bandi aperti degli enti già vinti, nello stesso gruppo CPV, passano davanti (score ≥ 90).
 */
export async function POST(req: Request) {
  try {
    const body = await req.json()
    const { cpv_codes, provincia } = body
    const limit = Math.min(Math.max(parseInt(String(body.limit ?? 20), 10) || 20, 1), 100)
    // Enti con cui l'impresa ha già vinto (profile.enti_vinti): i loro bandi aperti passano davanti
    const stazioni: string[] = Array.isArray(body.stazioni)
      ? body.stazioni.filter((s: unknown): s is string => typeof s === "string" && s.length > 0).slice(0, 100)
      : []

    if (!cpv_codes || !Array.isArray(cpv_codes) || cpv_codes.length === 0) {
      return NextResponse.json(
        { error: "cpv_codes (array) è obbligatorio" },
        { status: 400 }
      )
    }

    // Dynamic import
    let createAdminClient: typeof import("@/lib/supabase/admin").createAdminClient
    try {
      const mod = await import("@/lib/supabase/admin")
      createAdminClient = mod.createAdminClient
    } catch {
      return NextResponse.json(
        { error: "Database non configurato" },
        { status: 503 }
      )
    }

    let supabase: ReturnType<typeof createAdminClient>
    try {
      supabase = createAdminClient()
    } catch {
      return NextResponse.json(
        { error: "Impossibile connettersi al database" },
        { status: 503 }
      )
    }

    interface MatchResult {
      cig: string
      oggetto_gara: string
      importo: number | null
      provincia: string | null
      data_scadenza: string | null
      descrizione_cpv: string | null
      score: number
      cpv_match: string[]
      stato: string | null
      ente_vinto: boolean
    }

    // Gruppi CPV: il codice senza gli zeri finali, da 2 a 3 cifre (71000000 → "71", 71356000 → "713").
    // Il confronto per gruppo evita di perdere bandi con un codice vicino ma non identico (71300000 vs 71330000).
    const cpvPrefixes = (() => {
      const raw = (cpv_codes as unknown[])
        .map((c) => String(c).match(/^(\d{2,8})/)?.[1])
        .filter((c): c is string => !!c)
        .map((c) => {
          const p = c.replace(/0+$/, "")
          return p.length < 2 ? c.slice(0, 2) : p.slice(0, 3)
        })
      const uniq = [...new Set(raw)].sort((a, b) => a.length - b.length)
      // "71" copre già "713": tieni solo i prefissi non coperti da uno più corto
      return uniq.filter((p, i) => !uniq.slice(0, i).some((q) => p.startsWith(q)))
    })()
    const matchPrefixes = (codes: string | null | undefined): string[] => {
      if (!codes) return []
      const list = codes.split(/[,;\s]+/).map((c) => c.trim()).filter(Boolean)
      return cpvPrefixes.filter((p) => list.some((c) => c.startsWith(p)))
    }

    const matches: MatchResult[] = []
    const seenCigs = new Set<string>()
    // La stessa gara può arrivare con CIG ANAC (cig) e con numero avviso TED (ita_tenders):
    // seconda chiave di dedup su importo + giorno di scadenza
    const seenGare = new Set<string>()
    const isDuplicateGara = (importo: unknown, scadenza: string | null | undefined): boolean => {
      if (importo == null || !scadenza) return false
      const key = `${Number(importo).toFixed(2)}|${scadenza.slice(0, 10)}`
      if (seenGare.has(key)) return true
      seenGare.add(key)
      return false
    }

    // ── 0. Bandi aperti degli enti con cui l'impresa ha già vinto, nello stesso gruppo CPV ──
    if (stazioni.length > 0 && cpvPrefixes.length > 0) {
      try {
        const today = new Date().toISOString().split("T")[0]
        const { data: sameSa } = await supabase
          .from("cig")
          .select("cig, oggetto_gara, importo_lotto, provincia, data_scadenza_offerta, descrizione_cpv, cpv_code, stato, denominazione_amministrazione_appaltante")
          .in("denominazione_amministrazione_appaltante", stazioni)
          .or(cpvPrefixes.map((p) => `cpv_code.like.${p}%`).join(","))
          .gte("data_scadenza_offerta", today)
          .order("data_scadenza_offerta", { ascending: true })
          .limit(limit)

        for (const row of sameSa ?? []) {
          if (seenCigs.has(row.cig)) continue
          if (!isActiveTender(row)) continue
          seenCigs.add(row.cig)
          if (isDuplicateGara(row.importo_lotto, row.data_scadenza_offerta)) continue
          let score = 90
          if (provincia && row.provincia && row.provincia.toUpperCase() === provincia.toUpperCase()) score += 10
          matches.push({
            cig: row.cig,
            oggetto_gara: row.oggetto_gara || "Bando senza titolo",
            importo: row.importo_lotto != null ? Number(row.importo_lotto) : null,
            provincia: row.provincia,
            data_scadenza: row.data_scadenza_offerta,
            descrizione_cpv: row.descrizione_cpv,
            score: Math.min(100, score),
            cpv_match: ["ente già vinto", ...matchPrefixes(row.cpv_code)],
            stato: row.stato,
            ente_vinto: true,
          })
        }
      } catch (err) {
        console.warn("[match] enti vinti query error:", err)
      }
    }

    // ── 1. Cerca su ita_tenders (matching per gruppo CPV via codice_cpv) ──
    try {
      if (cpvPrefixes.length > 0) {
        const now = new Date()
        const today = now.toISOString().split("T")[0]
        const ninetyDaysAgo = new Date(now)
        ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90)
        const fallbackFrom = ninetyDaysAgo.toISOString().split("T")[0]

        // Query per CPV — prendiamo un pool ampio e filtriamo in JS
        const { data: itaData } = await supabase
          .from("ita_tenders")
          .select("id, oggetto, importo, provincia, data_scadenza, codice_cpv, cig, data_pubblicazione")
          // codice_cpv è una lista ("71300000, 45111250-5"): il gruppo può essere il primo codice o uno successivo
          .or(cpvPrefixes.flatMap(p => [`codice_cpv.like.${p}%`, `codice_cpv.like."%, ${p}%"`]).join(","))
          .gte("data_scadenza", fallbackFrom)  // esclude tutto ciò che è scaduto da più di 90 giorni
          .order("data_scadenza", { ascending: true, nullsFirst: false })
          .limit(limit * 3) // pool ampio per avere margine dopo il partizionamento

        if (itaData) {
          // Partiziona in attivi vs scaduti di recente
          const active: typeof itaData = []
          const recentlyExpired: typeof itaData = []

          for (const row of itaData) {
            if (!row.data_scadenza || row.data_scadenza >= today) {
              active.push(row)
            } else {
              recentlyExpired.push(row)
            }
          }

          const addItaRow = (row: (typeof itaData)[number], expired: boolean) => {
            const cigKey = row.cig || `ita:${row.id}`
            if (seenCigs.has(cigKey)) return
            seenCigs.add(cigKey)
            if (isDuplicateGara(row.importo, row.data_scadenza)) return

            const matchedCpvs = matchPrefixes(row.codice_cpv)

            let score = 60
            score += Math.min(matchedCpvs.length * 15, 30)
            if (provincia && row.provincia && row.provincia.toUpperCase() === provincia.toUpperCase()) {
              score += 10
            }
            if (expired) {
              score -= 25 // penalità pesante: mostrati solo come fallback
            }

            matches.push({
              cig: cigKey,
              oggetto_gara: row.oggetto || "Bando senza titolo",
              importo: row.importo != null ? Number(row.importo) : null,
              provincia: row.provincia,
              data_scadenza: row.data_scadenza,
              descrizione_cpv: row.codice_cpv,
              score: Math.max(0, Math.min(100, score)),
              cpv_match: matchedCpvs,
              stato: null,
              ente_vinto: false,
            })
          }

          // Prima i bandi attivi
          for (const row of active.slice(0, limit)) addItaRow(row, false)

          // Fallback: se pochi attivi, aggiungi scaduti recenti
          if (active.length < 5) {
            const slotsLeft = limit - active.length
            for (const row of recentlyExpired.slice(0, slotsLeft)) addItaRow(row, true)
          }
        }
      }
    } catch (err) {
      console.warn("[match] ita_tenders query error:", err)
    }

    // ── 2. Cerca su cig (matching testo + codice CPV) ──────────
    try {
      // 2b. Estrai parole descrittive per matching testuale
      const searchTerms = cpv_codes
        .slice(0, 5) // limita a 5 CPV per performance
        .map((c: string) => {
          // Rimuovi codice numerico se presente
          const desc = c.replace(/^\d{8}(-\d)?\s*[-–—]\s*/, "").trim()
          // Prendi le prime 2 parole significative (>= 4 caratteri)
          const words = desc
            .split(/\s+/)
            .filter((w: string) => w.length >= 4)
            .slice(0, 2)
          // "%" tra le parole: "Servizi di pulizia" deve matchare anche con parole intermedie
          return words.join("%")
        })
        .filter((t: string) => t.length >= 4)

      // Combina: gruppi CPV (colonna cpv_code) + termini testuali sulla descrizione
      const orParts: string[] = []
      for (const p of cpvPrefixes) {
        orParts.push(`cpv_code.like.${p}%`)
      }
      for (const term of searchTerms) {
        orParts.push(`descrizione_cpv.ilike.%${term}%`)
      }

      if (orParts.length > 0) {
        const { data: cigData } = await supabase
          .from("cig")
          .select("cig, oggetto_gara, importo_lotto, provincia, data_scadenza_offerta, descrizione_cpv, cpv_code, stato")
          .or(orParts.join(","))
          .gte("data_scadenza_offerta", new Date().toISOString().split("T")[0])
          .order("data_pubblicazione", { ascending: false })
          .limit(limit)

        if (cigData) {
          for (const row of cigData) {
            if (seenCigs.has(row.cig)) continue
            seenCigs.add(row.cig)

            // Filtra solo gare attive
            if (!isActiveTender(row)) continue
            if (isDuplicateGara(row.importo_lotto, row.data_scadenza_offerta)) continue

            // Score: base 50 per match testuale, 60 per match gruppo CPV
            const matchedCpvCodes = matchPrefixes(row.cpv_code)
            let score = matchedCpvCodes.length > 0 ? 60 : 50

            const matchedTerms = searchTerms.filter(
              (t: string) => row.descrizione_cpv && row.descrizione_cpv.toLowerCase().includes(t.toLowerCase())
            )
            // Bonus per match multipli
            score += Math.min((matchedTerms.length + matchedCpvCodes.length) * 10, 30)

            if (provincia && row.provincia && row.provincia.toUpperCase() === provincia.toUpperCase()) {
              score += 10
            }

            matches.push({
              cig: row.cig,
              oggetto_gara: row.oggetto_gara || "Bando senza titolo",
              importo: row.importo_lotto != null ? Number(row.importo_lotto) : null,
              provincia: row.provincia,
              data_scadenza: row.data_scadenza_offerta,
              descrizione_cpv: row.descrizione_cpv,
              score: Math.max(0, Math.min(100, score)),
              cpv_match: [...matchedCpvCodes, ...matchedTerms],
              stato: row.stato,
              ente_vinto: false,
            })
          }
        }
      }
    } catch (err) {
      console.warn("[match] cig query error:", err)
    }

    // ── Ordinamento finale ───────────────────────────────────────
    matches.sort((a, b) => b.score - a.score)
    const finalMatches = matches.slice(0, limit)

    return NextResponse.json({
      matches: finalMatches,
      total: finalMatches.length,
    })
  } catch (err) {
    console.error("[match] Unhandled error:", err)
    return NextResponse.json(
      { error: "Errore interno del server" },
      { status: 500 }
    )
  }
}
