// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
import "server-only"

/**
 * Gare (vista public.cig_gare) con codice CPV, divisione, provincia e regione, per le
 * pagine /codici-cpv, /codici-cpv/[divisione], /gara/[cig] e la sitemap.
 *
 * Codice CPV, divisione, provincia e regione sono colonne di cig calcolate dal database
 * (trigger trg_cig_deriva_cpv_luogo, vocabolario public.cpv_vocabolario, luoghi
 * public.geo_luoghi): vedi supabase/migrations/20261215000000_cig_cpv_luogo_strutturali.sql.
 */

import { createAdminClient } from "@/lib/supabase/admin"

// ─── Divisioni CPV ───────────────────────────────────────────────────────────

export interface CpvDivisione { code: string; label: string }

let divisioniCache: Promise<CpvDivisione[]> | null = null

/** Le 45 divisioni del CPV 2008 (livello 1 di cpv_vocabolario), in ordine di codice. */
export function getDivisioni(): Promise<CpvDivisione[]> {
  divisioniCache ??= (async () => {
    const { data, error } = await createAdminClient()
      .from("cpv_vocabolario")
      .select("divisione,label_it")
      .eq("livello", 1)
      .order("divisione")
    if (error) {
      divisioniCache = null
      throw new Error("Lettura divisioni CPV: " + error.message)
    }
    return (data as unknown as { divisione: string; label_it: string }[])
      .map(d => ({ code: d.divisione, label: d.label_it }))
  })()
  return divisioniCache
}

export async function getDivisione(code: string): Promise<CpvDivisione | null> {
  return (await getDivisioni()).find(d => d.code === code) ?? null
}

// ─── Gare ────────────────────────────────────────────────────────────────────

export interface Gara {
  cig: string
  oggetto: string | null
  cpvCode: string | null
  cpvLabel: string | null
  divisione: string | null
  provincia: string | null
  regione: string | null
  luogo: string | null
  natura: string | null
  importo: number | null
  dataPubblicazione: string | null
  dataScadenza: string | null
  stazione: string | null
  anacIdAvviso: string | null
  stato: string | null
}

const COLUMNS =
  "cig,oggetto_gara,descrizione_cpv,cpv_code,cpv_divisione,cpv_label,provincia,sezione_regionale,provincia_norm,regione," +
  "oggetto_principale_contratto,importo_lotto,data_pubblicazione,data_scadenza_offerta," +
  "denominazione_amministrazione_appaltante,anac_id_avviso,stato"

type Row = Record<string, string | number | null>

/** Alcuni oggetti PVL arrivano con entità HTML ("l&#8217;affidamento", "attivit&#224;"). */
function decodeEntities(s: string | null): string | null {
  if (!s) return s
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
}

function toGara(r: Row): Gara {
  const cpvCode = (r.cpv_code as string | null) ?? null
  return {
    cig: r.cig as string,
    oggetto: decodeEntities((r.oggetto_gara as string | null) ?? null),
    cpvCode,
    cpvLabel: (r.cpv_label as string | null) ?? (r.descrizione_cpv as string | null) ?? null,
    divisione: (r.cpv_divisione as string | null) ?? null,
    provincia: (r.provincia_norm as string | null) ?? null,
    regione: (r.regione as string | null) ?? null,
    luogo: (r.provincia as string | null) ?? (r.sezione_regionale as string | null) ?? null,
    natura: (r.oggetto_principale_contratto as string | null) ?? null,
    importo: typeof r.importo_lotto === "number" ? r.importo_lotto : null,
    dataPubblicazione: (r.data_pubblicazione as string | null) ?? null,
    dataScadenza: (r.data_scadenza_offerta as string | null) ?? null,
    stazione: (r.denominazione_amministrazione_appaltante as string | null) ?? null,
    anacIdAvviso: (r.anac_id_avviso as string | null) ?? null,
    stato: (r.stato as string | null) ?? null,
  }
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

let cache: { at: number; gare: Gara[] } | null = null
const TTL_MS = 60 * 60 * 1000

/** Tutte le gare con termine offerte non scaduto (o senza termine). */
export async function getGareAperte(): Promise<Gara[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.gare
  const supabase = createAdminClient()
  const rows: Row[] = []
  const pageSize = 1000
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("cig_gare")
      .select(COLUMNS)
      .eq("stato", "active")
      .or(`data_scadenza_offerta.gte.${today()},data_scadenza_offerta.is.null`)
      .order("cig")
      .range(from, from + pageSize - 1)
    if (error) throw new Error("Lettura gare aperte: " + error.message)
    rows.push(...(data as unknown as Row[]))
    if (!data || data.length < pageSize) break
  }
  const gare = rows.map(toGara)
  cache = { at: Date.now(), gare }
  return gare
}

export async function getGara(cig: string): Promise<Gara | null> {
  const { data, error } = await createAdminClient().from("cig_gare").select(COLUMNS).eq("cig", cig).maybeSingle()
  if (error) throw new Error("Lettura gara: " + error.message)
  return data ? toGara(data as unknown as Row) : null
}

// ─── Aggregazioni ────────────────────────────────────────────────────────────

export function countBy<T>(items: T[], key: (t: T) => string | null): [string, number][] {
  const m = new Map<string, number>()
  for (const it of items) {
    const k = key(it)
    if (k) m.set(k, (m.get(k) ?? 0) + 1)
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}

/**
 * Una riga per procedura (avviso ANAC): una gara divisa in N lotti ha N CIG ma conta
 * una volta sola, come le "gare" di iaGare. Tiene il primo lotto incontrato.
 */
export function unaPerProcedura(gare: Gara[]): Gara[] {
  const visti = new Set<string>()
  return gare.filter(g => {
    const k = g.anacIdAvviso ?? g.cig
    if (visti.has(k)) return false
    visti.add(k)
    return true
  })
}

/** Gare più recenti per data di pubblicazione. */
export function piuRecenti(gare: Gara[], n: number): Gara[] {
  return [...gare].sort((a, b) => (b.dataPubblicazione ?? "").localeCompare(a.dataPubblicazione ?? "")).slice(0, n)
}

// ─── Formattazione ───────────────────────────────────────────────────────────

export function fmtEuro(v: number | null): string {
  return v == null ? "—" : v.toLocaleString("it-IT", { maximumFractionDigits: 0 }) + " €"
}

export function fmtData(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso + "T00:00:00")
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" })
}

export function pvlUrl(anacIdAvviso: string | null): string | null {
  return anacIdAvviso ? `https://pubblicitalegale.anticorruzione.it/bandi/${anacIdAvviso}` : null
}
