// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
import { NextResponse } from "next/server"
import { isActiveTender } from "@/lib/utils/tenderLogic"

/**
 * POST /api/profiling/match
 *
 * Matching bandi — riceve una lista di descrizioni CPV e restituisce
 * i bandi attivi compatibili dalle tabelle `cig` e `ita_tenders`.
 *
 * La tabella `ita_tenders` ha un campo `codice_cpv` (codice numerico)
 * mentre la tabella `cig` ha solo `descrizione_cpv` (testo).
 */
export async function POST(req: Request) {
  try {
    const body = await req.json()
    const { cpv_codes, provincia } = body
    const limit = Math.min(Math.max(parseInt(String(body.limit ?? 20), 10) || 20, 1), 100)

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

    // ── 1. Cerca su ita_tenders (matching preciso via codice_cpv) ──
    try {
      // Estrai solo i codici numerici CPV dalle descriptions
      const cpvCodes = cpv_codes
        .map((c: string) => {
          const match = c.match(/^(\d{8})/)
          return match ? match[1] : null
        })
        .filter(Boolean) as string[]

      if (cpvCodes.length > 0) {
        const now = new Date()
        const today = now.toISOString().split("T")[0]
        const ninetyDaysAgo = new Date(now)
        ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90)
        const fallbackFrom = ninetyDaysAgo.toISOString().split("T")[0]

        // Query per CPV — prendiamo un pool ampio e filtriamo in JS
        const { data: itaData } = await supabase
          .from("ita_tenders")
          .select("id, oggetto, importo, provincia, data_scadenza, codice_cpv, cig, data_pubblicazione")
          .or(cpvCodes.map(c => `codice_cpv.ilike.%${c}%`).join(","))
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

            const matchedCpvs = cpvCodes.filter(
              (c) => row.codice_cpv && row.codice_cpv.includes(c)
            )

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
      // 2a. Estrai codici CPV numerici (8 cifre) per matching esatto
      const cpvNumericCodes = cpv_codes
        .map((c: string) => {
          const match = c.match(/^(\d{8})/)
          return match ? match[1] : null
        })
        .filter(Boolean) as string[]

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

      // Combina: codici CPV + termini testuali
      const orParts: string[] = []
      for (const code of cpvNumericCodes) {
        orParts.push(`descrizione_cpv.ilike.%${code}%`)
      }
      for (const term of searchTerms) {
        orParts.push(`descrizione_cpv.ilike.%${term}%`)
      }

      if (orParts.length > 0) {
        const { data: cigData } = await supabase
          .from("cig")
          .select("cig, oggetto_gara, importo_lotto, provincia, data_scadenza_offerta, descrizione_cpv, stato")
          .or(orParts.join(","))
          .order("data_pubblicazione", { ascending: false })
          .limit(limit)

        if (cigData) {
          for (const row of cigData) {
            if (seenCigs.has(row.cig)) continue
            seenCigs.add(row.cig)

            // Filtra solo gare attive
            if (!isActiveTender(row)) continue
            if (isDuplicateGara(row.importo_lotto, row.data_scadenza_offerta)) continue

            // Score: base 50 per match testuale, 60 per match codice CPV
            const cpvCodeMatch = cpvNumericCodes.some(
              (c) => row.descrizione_cpv && row.descrizione_cpv.includes(c)
            )
            let score = cpvCodeMatch ? 60 : 50

            const matchedTerms = searchTerms.filter(
              (t: string) => row.descrizione_cpv && row.descrizione_cpv.toLowerCase().includes(t.toLowerCase())
            )
            // Bonus per match multipli
            const matchedCpvCodes = cpvNumericCodes.filter(
              (c) => row.descrizione_cpv && row.descrizione_cpv.includes(c)
            )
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
