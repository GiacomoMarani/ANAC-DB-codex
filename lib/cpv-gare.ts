// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
import "server-only"

/**
 * Gare aperte (tabella cig) arricchite con codice CPV, divisione, provincia e regione,
 * per le pagine /codici-cpv, /codici-cpv/[divisione] e /gara/[cig].
 *
 * La PVL ANAC fornisce solo la descrizione del CPV ("Servizi di ingegneria"), non il
 * codice: il codice si ricava dal vocabolario CPV 2008 (public/cpv/cpv-full.json),
 * dove le etichette italiane sono univoche (verificato: 5.683/5.685 gare abbinate).
 */

import cpvFull from "@/public/cpv/cpv-full.json"
import { createAdminClient } from "@/lib/supabase/admin"
import { resolveLuogo } from "@/lib/geo-it"

// ─── Vocabolario CPV ─────────────────────────────────────────────────────────

/** [code, labelIt, level, parentCode, division, isLeaf, search] */
type RawItem = [string, string, number, string | null, string, number, string]

function normLabel(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
}

const CODE_BY_LABEL = new Map<string, string>()
const LABEL_BY_CODE = new Map<string, string>()
for (const [code, label] of (cpvFull as unknown as { items: RawItem[] }).items) {
  const c8 = code.slice(0, 8)
  LABEL_BY_CODE.set(c8, label)
  const k = normLabel(label)
  if (!CODE_BY_LABEL.has(k)) CODE_BY_LABEL.set(k, c8)
}

export interface CpvDivisione { code: string; label: string }

export const DIVISIONI: CpvDivisione[] = (cpvFull as { divisions: { code: string; label: string }[] }).divisions
  .map(d => ({ code: d.code, label: d.label }))

export function divisioneLabel(code: string): string | null {
  return DIVISIONI.find(d => d.code === code)?.label ?? null
}

/** Codice CPV a 8 cifre da un valore che può essere già un codice o una descrizione. */
export function cpvCodeOf(raw: string | null): string | null {
  if (!raw) return null
  const m = raw.match(/^(\d{8})/)
  if (m) return m[1]
  return CODE_BY_LABEL.get(normLabel(raw)) ?? null
}

export function cpvLabelOf(code: string): string | null {
  return LABEL_BY_CODE.get(code) ?? null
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
  "cig,oggetto_gara,descrizione_cpv,provincia,sezione_regionale,oggetto_principale_contratto,importo_lotto," +
  "data_pubblicazione,data_scadenza_offerta,denominazione_amministrazione_appaltante,anac_id_avviso,stato"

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
  const cpvRaw = (r.descrizione_cpv as string | null) ?? null
  const cpvCode = cpvCodeOf(cpvRaw)
  const luogo = (r.provincia as string | null) ?? (r.sezione_regionale as string | null) ?? null
  const geo = resolveLuogo(luogo)
  return {
    cig: r.cig as string,
    oggetto: decodeEntities((r.oggetto_gara as string | null) ?? null),
    cpvCode,
    cpvLabel: cpvCode ? cpvLabelOf(cpvCode) : cpvRaw,
    divisione: cpvCode ? cpvCode.slice(0, 2) : null,
    provincia: geo.provincia,
    regione: geo.regione,
    luogo,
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
      .from("cig")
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
  const { data, error } = await createAdminClient().from("cig").select(COLUMNS).eq("cig", cig).maybeSingle()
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
