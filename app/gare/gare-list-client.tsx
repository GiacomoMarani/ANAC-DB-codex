// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
"use client"

import { useState, useCallback, useMemo, useRef, useEffect, createContext, useContext } from "react"
import useSWR from "swr"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import {
  Search, SlidersHorizontal, ChevronLeft, ChevronRight,
  ExternalLink, Clock, Euro, Building2, MapPin, FileText, Loader2,
  Globe, ShieldCheck, Database, Sparkles, Key, X, ChevronDown, ChevronUp,
  Copy, Download, Check, History,
} from "lucide-react"
import { Button }  from "@/components/ui/button"
import { Input }   from "@/components/ui/input"
import { Badge }   from "@/components/ui/badge"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"
import type { SourceKey } from "@/lib/sources/types"
import { SOURCE_LABELS, SOURCE_COLORS, buildAnacCigUrl } from "@/lib/sources/types"
import type { NormalizedTender } from "@/lib/sources/types"
import { useDebounce } from "@/hooks/use-debounce"
import { useSearchParams } from "next/navigation"
import {
  getGeminiKey, setGeminiKey, removeGeminiKey,
  getCachedAnalysis, setCachedAnalysis,
  analyzeWithStreamingAndGrounding,
  DEFAULT_MODEL, FALLBACK_MODELS,
  type StreamCallbacks,
} from "@/lib/ai/gemini-client"

// ─── Types ────────────────────────────────────────────────────────────────────

interface CigLotto {
  cig:         string
  lotto:       string
  valore_lotto: number
}

interface TenderItem {
  id:                  string | number
  cig:                 CigLotto[] | string | null
  oggetto:             string | null
  importo:             number | null
  stato:               string | null
  provincia:           string | null
  data_pubblicazione:  string | null
  data_scadenza:       string | null
  tipo_contratto:      string | null
  descrizione_cpv:     string | null
  sources:             string
  link_originale:      string | null
  stazione_appaltante: string | null
  country?:            string | null
}

interface TendersResponse {
  items:   TenderItem[]
  total:   number
  sources?: { source: SourceKey; count: number; error?: string }[]
}

// ─── Fonti disponibili ────────────────────────────────────────────────────────

const ALL_SOURCES: { value: SourceKey | "all"; label: string; flag?: string }[] = [
  { value: "all",          label: "Tutte le fonti" },
  { value: "anac",         label: "ANAC (Bandi in corso)", flag: "🏛️" },
  { value: "ted",          label: "TED Europa",             flag: "🇪🇺" },
  // Fonti dirette internazionali
  { value: "boamp",            label: "BOAMP (Francia)",          flag: "🇫🇷" },
  { value: "contracts_finder", label: "Contracts Finder (UK)",    flag: "🇬🇧" },
  { value: "grants_gov",       label: "Grants.gov (USA)",         flag: "🇺🇸" },
  { value: "ec_funding",       label: "EU Funding Portal",        flag: "🇪🇺" },
  // Sotto-fonti ITA (piattaforme regionali italiane)
  { value: "sintel",       label: "Sintel",                 flag: "📡" },
  { value: "mepa",         label: "MePA",                   flag: "📡" },
  { value: "start_toscana", label: "Start Toscana",         flag: "📡" },
  { value: "halleyweb",    label: "Halley Web",             flag: "📡" },
  { value: "place_vda",    label: "Valle d'Aosta",          flag: "📡" },
  { value: "intercenter",      label: "Intercenter",              flag: "📡" },
  { value: "sardegna",         label: "Sardegna CAT",              flag: "📡" },
  { value: "tuttogare",        label: "TuttoGare",                 flag: "📡" },
  { value: "lazio_stella",     label: "Lazio (S.TEL.LA.)",          flag: "📡" },
  { value: "estar",            label: "ESTAR Toscana",              flag: "📡" },
  { value: "bolzano",          label: "Alto Adige",                 flag: "📡" },
  { value: "digitalpa",        label: "DigitalPA",                  flag: "📡" },
  { value: "abruzzo",          label: "Abruzzo",                    flag: "📡" },
  { value: "net4market",       label: "Net4Market",                 flag: "📡" },
  { value: "acquedotto_fiora", label: "Acquedotto del Fiora",       flag: "📡" },
  { value: "empulia",          label: "EmPulia",                    flag: "📡" },
  { value: "soresa",           label: "SoReSa Campania",            flag: "📡" },
  { value: "efvg",             label: "Friuli Venezia Giulia",      flag: "📡" },
  // Sotto-fonti ITA scoperte 2026-09-02 (multi-page scan API)
  { value: "esercito_difesa",  label: "Esercito / Difesa",          flag: "🪖" },
  { value: "jaggaer",          label: "Jaggaer",                    flag: "📡" },
  { value: "arpa_piemonte",    label: "ARPA Piemonte",              flag: "📡" },
  { value: "cnr",              label: "CNR",                        flag: "🔬" },
  { value: "metro_roma",       label: "Metro Roma",                 flag: "🚇" },
  { value: "comune_milano",    label: "Comune di Milano",           flag: "🏛️" },
]

// ─── Search Context (per highlight nei risultati) ─────────────────────────────

const SearchQueryContext = createContext<string>("")

// ─── Helpers ─────────────────────────────────────────────────────────────────

const fetcher = async (url: string) => {
  const res = await fetch(url)
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}))
    throw new Error(errJson.error || `HTTP ${res.status}`)
  }
  const json = await res.json()
  if (json.error) {
    throw new Error(json.error)
  }
  return json
}

function formatCurrency(v: number | null) {
  if (!v) return null
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 2 }).format(v)
}

function formatDate(d: string | null) {
  if (!d) return null
  try { return new Date(d).toLocaleDateString("it-IT") } catch { return d }
}

// ─── Highlight Helper ────────────────────────────────────────────────────────

function HighlightText({ text, query }: { text: string; query: string }) {
  if (!query || !text) return <>{text}</>
  const words = query.trim().split(/\s+/).filter(w => w.length >= 2)
  if (words.length === 0) return <>{text}</>
  const regex = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi")
  const parts = text.split(regex)
  return (
    <>
      {parts.map((part, i) =>
        regex.test(part)
          ? <mark key={i} className="bg-yellow-100/80 dark:bg-yellow-400/20 text-inherit rounded-sm px-0.5">{part}</mark>
          : part
      )}
    </>
  )
}

// ─── Recent Searches ─────────────────────────────────────────────────────────

const RECENT_SEARCHES_KEY = "anac_recent_searches"
const MAX_RECENT_SEARCHES = 8

function getRecentSearches(): string[] {
  if (typeof window === "undefined") return []
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY)
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}

function addRecentSearch(query: string) {
  if (!query.trim() || typeof window === "undefined") return
  const searches = getRecentSearches().filter(s => s.toLowerCase() !== query.trim().toLowerCase())
  searches.unshift(query.trim())
  localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(searches.slice(0, MAX_RECENT_SEARCHES)))
}

function clearRecentSearches() {
  if (typeof window === "undefined") return
  localStorage.removeItem(RECENT_SEARCHES_KEY)
}

function daysUntil(d: string | null): number | null {
  if (!d) return null
  // Treat YYYY-MM-DD dates as local midnight, not UTC
  const dateStr = d.length === 10 ? `${d}T00:00:00` : d
  const diff = new Date(dateStr).getTime() - Date.now()
  return Math.ceil(diff / 86_400_000)
}

function isPublishedWithinHours(d: string | null, hours: number): boolean {
  if (!d) return false
  const value = d.trim()
  const now = Date.now()
  const cutoff = now - hours * 3_600_000

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const dayStart = new Date(`${value}T00:00:00`).getTime()
    const dayEnd = new Date(`${value}T23:59:59.999`).getTime()
    if (Number.isNaN(dayStart) || Number.isNaN(dayEnd)) return false
    return dayEnd >= cutoff && dayStart <= now
  }

  const publishedAt = new Date(value).getTime()
  if (Number.isNaN(publishedAt)) return false
  return publishedAt >= cutoff && publishedAt <= now
}

// ─── AI helpers moved to @/lib/ai/gemini-client ─────────────────────────────



function AiKeyModal({ onClose, onKeyChange }: { onClose: () => void; onKeyChange: (enabled: boolean) => void }) {
  const [key, setKeyVal] = useState(getGeminiKey() || "")
  const [saved, setSaved] = useState(false)

  const handleSave = () => {
    if (key.trim()) {
      setGeminiKey(key.trim())
      onKeyChange(true)
      setSaved(true)
      setTimeout(() => onClose(), 800)
    }
  }

  const handleRemove = () => {
    removeGeminiKey()
    onKeyChange(false)
    setKeyVal("")
    setSaved(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-card border rounded-2xl shadow-2xl w-full max-w-md mx-4 p-6 space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-amber-500" />
            <h3 className="font-semibold text-lg">Configurazione AI</h3>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="text-sm text-muted-foreground">
          Inserisci la tua API key di <strong>Google Gemini</strong> per abilitare l&apos;analisi AI dei bandi.
          La chiave viene salvata solo nel tuo browser.
        </p>

        <div className="space-y-2">
          <label className="text-sm font-medium">Gemini API Key</label>
          <Input
            type="password"
            placeholder="AIzaSy..."
            value={key}
            onChange={e => setKeyVal(e.target.value)}
            className="font-mono text-sm"
          />
          <p className="text-xs text-muted-foreground">
            Ottieni una chiave da{" "}
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline"
            >
              Google AI Studio
            </a>
          </p>
        </div>

        <div className="flex gap-2">
          <Button onClick={handleSave} disabled={!key.trim()} className="flex-1 gap-2">
            <Key className="h-4 w-4" />
            {saved ? "✓ Salvata!" : "Salva"}
          </Button>
          {getGeminiKey() && (
            <Button variant="outline" onClick={handleRemove} className="text-red-600 hover:text-red-700">
              Rimuovi
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Helpers per rendering AI ────────────────────────────────────────────────

function AiAnalysisMarkdown({ content }: { content: string }) {
  return (
    <div className="min-w-0 font-[system-ui] text-[0.925rem] leading-7 text-slate-700">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          h1: ({ children }) => <h1 className="mt-8 mb-3 text-xl font-bold tracking-tight text-slate-950 first:mt-0">{children}</h1>,
          h2: ({ children }) => <h2 className="mt-8 mb-3 border-b border-slate-200 pb-2 text-lg font-bold tracking-tight text-slate-950 first:mt-0">{children}</h2>,
          h3: ({ children }) => <h3 className="mt-8 mb-3 border-b border-slate-200 pb-2 text-base font-bold tracking-tight text-slate-950 first:mt-0">{children}</h3>,
          h4: ({ children }) => <h4 className="mt-5 mb-2 font-semibold text-slate-950">{children}</h4>,
          p: ({ children }) => <p className="my-3 max-w-5xl text-pretty">{children}</p>,
          ul: ({ children }) => <ul className="my-3 max-w-5xl list-disc space-y-1.5 pl-6 marker:text-violet-500">{children}</ul>,
          ol: ({ children }) => <ol className="my-3 max-w-5xl list-decimal space-y-1.5 pl-6 marker:font-semibold marker:text-violet-600">{children}</ol>,
          li: ({ children }) => <li className="pl-1">{children}</li>,
          strong: ({ children }) => <strong className="font-semibold text-slate-950">{children}</strong>,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-2 transition-colors hover:text-blue-900"
            >
              {children}<span aria-hidden="true"> ↗</span>
            </a>
          ),
          blockquote: ({ children }) => <blockquote className="my-4 max-w-5xl border-l-4 border-violet-400 bg-violet-50 px-4 py-2 text-slate-700">{children}</blockquote>,
          hr: () => <hr className="my-6 border-slate-200" />,
          table: ({ children }) => (
            <div className="my-4 max-w-5xl overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full min-w-[620px] border-collapse text-left text-sm [&_tbody_tr:nth-child(even)]:bg-slate-50">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-slate-100 text-slate-950">{children}</thead>,
          th: ({ children }) => <th className="border-b border-r border-slate-200 px-4 py-2.5 font-semibold last:border-r-0">{children}</th>,
          td: ({ children }) => <td className="border-b border-r border-slate-200 px-4 py-2.5 align-top last:border-r-0 [&_a]:break-words">{children}</td>,
          pre: ({ children }) => <pre className="my-4 max-w-5xl overflow-x-auto rounded-lg bg-slate-950 p-4 text-xs leading-6 text-slate-100">{children}</pre>,
          code: ({ children }) => <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.85em] text-slate-900">{children}</code>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}

function downloadFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function downloadAsDocx(content: string, filename: string) {
  const html = `
<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word'>
<head><meta charset='utf-8'><title>${filename}</title>
<style>body{font-family:Calibri,sans-serif;font-size:11pt;line-height:1.6;color:#333}h3{color:#b45309;margin-top:16pt}strong{color:#92400e}ul,ol{margin-left:20pt}</style>
</head><body>
${content
  .replace(/^#{1,4}\s+(.+)$/gm, '<h3>$1</h3>')
  .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
  .replace(/^(\d+)\.\s+(.+)$/gm, '<p style="margin-left:20pt"><b>$1.</b> $2</p>')
  .replace(/^[-•]\s+(.+)$/gm, '<p style="margin-left:30pt">• $1</p>')
  .replace(/\n/g, '<br>')}
</body></html>`
  downloadFile(html, filename + '.doc', 'application/msword')
}

// ─── AI Analysis Panel (inline expandable) ───────────────────────────────────

function AiAnalysisPanel({ tender, sourceUrl, enabled }: { tender: TenderItem; sourceUrl?: string; enabled: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading]   = useState(false)
  const [result, setResult]     = useState<string | null>(null)
  const [error, setError]       = useState<string | null>(null)
  const [copied, setCopied]     = useState(false)
  const [fallbackMsg, setFallbackMsg] = useState<string | null>(null)
  const accumulatedRef = useRef("")

  const tenderId = String(tender.cig ?? tender.id)
  const fileName = `analisi_${tenderId}`

  const buildPrompt = () => {
    const cigCode = getCigCode(tender.cig)
    const sourceUrl_ = sourceUrl || tender.link_originale || "Non disponibile"
    return `Analizza questo bando di gara e CERCA SUL WEB informazioni aggiornate.

## Dati del bando

| Campo | Valore |
|-------|--------|
| **Oggetto** | ${tender.oggetto || "Non specificato"} |
| **CIG** | ${cigCode !== "—" ? cigCode : "Non disponibile"} |
| **Importo stimato** | ${formatCurrency(tender.importo) || "Non specificato"} |
| **Stazione appaltante** | ${tender.stazione_appaltante || "Non specificata"} |
| **CPV** | ${tender.descrizione_cpv || "Non specificato"} |
| **Tipo contratto** | ${tender.tipo_contratto || "Non specificato"} |
| **Stato** | ${tender.stato || "Non specificato"} |
| **Provincia** | ${tender.provincia || "Non specificata"} |
| **Data pubblicazione** | ${formatDate(tender.data_pubblicazione) || "Non specificata"} |
| **Scadenza offerte** | ${formatDate(tender.data_scadenza) || "Non specificata"} |
| **Fonte** | ${tender.sources?.toUpperCase() || "Non specificata"} |
| **Link fonte** | ${sourceUrl_} |

## Istruzioni

Cerca sul web usando il CIG, il nome della stazione appaltante e l'oggetto del bando.
Fornisci un'analisi strutturata con ESATTAMENTE queste 6 sezioni:
Usa Markdown GitHub Flavored valido: titoli di terzo livello, tabelle con intestazioni e liste puntate. Non usare HTML.

### 1. Sintesi
Cosa richiede il bando in 2-3 frasi chiare. Indica il settore merceologico e la tipologia di prestazione (fornitura, servizio, lavori).

### 2. Date chiave
Elenca in formato tabella:
- Data pubblicazione
- Scadenza presentazione offerte (con giorni rimanenti)
- Data apertura buste (se trovata)
- Eventuali proroghe o rettifiche trovate

### 3. Link utili
Cerca e fornisci i link DIRETTI e VERIFICATI a:
- Pagina ufficiale del bando sulla piattaforma di e-procurement
- Pagina di download della documentazione di gara
- Disciplinare, capitolato, modelli di partecipazione
- Chiarimenti/FAQ pubblicati
Se un link non è trovato, scrivi "Non trovato" — non inventare URL.

### 4. Dove scaricare la documentazione
Indica con precisione:
- Nome della piattaforma telematica (es. Sintel, MePA, SardegnaCAT, Start Toscana, Stella)
- Sezione specifica dove cercare
- Eventuali credenziali o registrazioni necessarie per accedere

### 5. Requisiti di partecipazione
- Requisiti di capacità tecnica e professionale
- Requisiti di capacità economico-finanziaria
- Certificazioni obbligatorie (SOA, ISO, ecc.)
- Forma di partecipazione ammessa (singola, RTI, consorzio)
Se non trovi i dettagli, indica dove consultarli (disciplinare, sezione X).

### 6. Consiglio rapido
Valutazione sintetica: vale la pena approfondire? Per quale tipo di azienda? Punti di attenzione.`
  }

  const handleAnalyze = async () => {
    const apiKey = getGeminiKey()
    if (!apiKey) return
    const cached = getCachedAnalysis(tenderId)
    if (cached) { setResult(cached); setExpanded(true); return }
    setLoading(true); setError(null); setExpanded(true); setFallbackMsg(null)
    accumulatedRef.current = ""

    try {
      const prompt = buildPrompt()
      const callbacks: StreamCallbacks = {
        onChunk: (text) => {
          accumulatedRef.current += text
          setResult(accumulatedRef.current)
        },
        onModelFallback: (from, to) => {
          const shortTo = to.replace("gemini-", "")
          setFallbackMsg(`Quota ${from.replace("gemini-", "")} esaurita — continuo con ${shortTo}`)
          setTimeout(() => setFallbackMsg(null), 6000)
        },
        onContinuation: (part) => {
          accumulatedRef.current += "\n\n---\n\n> **▸ Continuazione automatica**\n\n"
          setResult(accumulatedRef.current)
        },
      }

      const { text } = await analyzeWithStreamingAndGrounding(apiKey, prompt, callbacks)
      setResult(text)
      setCachedAnalysis(tenderId, text)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Errore durante l'analisi")
    } finally { setLoading(false) }
  }

  const handleCopy = async () => {
    if (!result) return
    await navigator.clipboard.writeText(result)
    setCopied(true); setTimeout(() => setCopied(false), 2000)
  }

  if (!enabled) return null

  return (
    <div className="pt-2">
      {!expanded ? (
        <button onClick={handleAnalyze} className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-600 transition-colors hover:text-violet-800">
          <Sparkles className="h-3.5 w-3.5" /> Analizza con AI
        </button>
      ) : (
        <div className="space-y-2">
          <button onClick={() => setExpanded(false)} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronUp className="h-3 w-3" /> Chiudi analisi
          </button>
          <div className="rounded-xl border border-l-4 border-slate-200 border-l-violet-500 bg-slate-50/80 p-4 shadow-sm sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-violet-600" />
                <span className="text-sm font-semibold text-slate-900">Analisi AI</span>
              </div>
              {result && !loading && (
                <div className="flex flex-wrap items-center justify-end gap-1">
                  <button onClick={handleCopy} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-950" title="Copia testo">
                    {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copied ? "Copiato!" : "Copia"}
                  </button>
                  <button onClick={() => downloadFile(result, fileName + '.md', 'text/markdown')} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-950" title="Scarica come Markdown">
                    <Download className="h-3 w-3" /> .md
                  </button>
                  <button onClick={() => downloadAsDocx(result, fileName)} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-600 transition-colors hover:bg-slate-200/80 hover:text-slate-950" title="Scarica come Word">
                    <Download className="h-3 w-3" /> .doc
                  </button>
                </div>
              )}
            </div>
            {fallbackMsg && (
              <div className="mb-2 flex items-center gap-2 rounded-md bg-amber-100 px-3 py-1.5 text-xs text-amber-700">
                <span>⚠️ {fallbackMsg}</span>
              </div>
            )}
            {loading && !result && (<div className="flex items-center gap-2 text-sm text-muted-foreground py-4"><Loader2 className="h-4 w-4 animate-spin" /> Analisi in corso...</div>)}
            {error && (<p className="text-sm text-red-600">{error}</p>)}
            {result && (
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <AiAnalysisMarkdown content={result} />
              </div>
            )}
            {loading && result && (
              <div className="mt-2 flex items-center gap-1.5 border-t border-slate-200 pt-2 text-xs text-violet-600">
                <Loader2 className="h-3 w-3 animate-spin" /> Generazione in corso...
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}


function ScadenzaBadge({ data }: { data: string | null }) {
  const days = daysUntil(data)
  if (days === null) return null
  const label = days <= 0 ? "Scaduta" : days === 1 ? "Scade domani" : `Scade tra ${days} giorni`
  const color = days <= 3 ? "text-orange-500" : days <= 10 ? "text-yellow-600" : "text-green-600"
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${color}`}>
      <Clock className="h-3 w-3" />
      {label}
    </span>
  )
}

function SourceBadge({ source }: { source: string }) {
  const key    = source as SourceKey
  const colors = SOURCE_COLORS[key] ?? { bg: "bg-gray-500/15", text: "text-gray-700 dark:text-gray-300", border: "border-gray-200 dark:border-gray-700" }
  const label  = SOURCE_LABELS[key] ?? source.toUpperCase()
  const entry  = ALL_SOURCES.find(s => s.value === key)

  return (
    <Badge
      variant="outline"
      className={`text-xs font-medium px-2 py-0.5 ${colors.bg} ${colors.text} ${colors.border}`}
    >
      {entry?.flag && <span className="mr-1">{entry.flag}</span>}
      {label}
    </Badge>
  )
}

// ─── ANAC Supabase Panel ──────────────────────────────────────────────────────

function AnacDbPanel({ total, isLoading }: { total: number; isLoading: boolean }) {
  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 dark:bg-indigo-950/20 dark:border-indigo-800/50 p-4 space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <ShieldCheck className="h-4 w-4 text-indigo-600 shrink-0" />
        <span className="text-sm font-semibold text-indigo-700 dark:text-indigo-300">
          BDNCP · Bandi in Corso
        </span>
        <span className="inline-flex items-center gap-1 text-xs text-emerald-600 font-medium">
          <Database className="h-3 w-3" /> Sincronizzato
        </span>
      </div>
      {!isLoading && total > 0 && (
        <p className="text-xs text-indigo-600/70">
          <span className="font-semibold">{total.toLocaleString("it-IT")}</span>{" "}
          bandi attivi · BDNCP — Autorità Nazionale Anticorruzione
        </p>
      )}
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

/** Importo filter ranges (mapped to Supabase importo_min/importo_max) */
const IMPORTO_RANGES: Record<string, { min?: number; max?: number }> = {
  "< €40.000":    { max: 40_000 },
  "€40k – €150k": { min: 40_000,    max: 150_000 },
  "€150k – €1M":  { min: 150_000,   max: 1_000_000 },
  "€1M – €5M":    { min: 1_000_000, max: 5_000_000 },
  "> €5M":        { min: 5_000_000 },
}

/** Map tipo filter to oggetto_principale_contratto values */
const TIPO_TO_CONTRATTO: Record<string, string> = {
  goods:    "FORNITURE",
  services: "SERVIZI",
  works:    "LAVORI",
}

interface CigApiResponse {
  data: TenderItem[]
  count: number
  totalPages: number
}

export function GareListClient() {
  const searchParams = useSearchParams()

  const initialSource = (searchParams.get("source") as SourceKey | "all") || "all"
  const initialSearch = searchParams.get("q") || searchParams.get("search") || ""
  const initialTipo = searchParams.get("tipo") || ""
  const initialImporto = searchParams.get("importo") || ""
  const initialScadenza = searchParams.get("scadenza") || ""
  const initialPubblicazione = searchParams.get("pubblicazione") || ""
  const initialCpv = searchParams.get("cpv") || ""
  const initialPage = Math.max(0, parseInt(searchParams.get("p") || "0", 10) || 0)

  const [search,   setSearch]   = useState(initialSearch)
  const [tipo,     setTipo]     = useState(initialTipo)
  const [importo,  setImporto]  = useState(initialImporto)
  const [scadenza, setScadenza] = useState(initialScadenza)
  const [pubblicazione, setPubblicazione] = useState(initialPubblicazione)
  const [source,   setSource]   = useState<SourceKey | "all">(initialSource)
  const [cpv,      setCpv]      = useState(initialCpv)
  const [page,     setPage]     = useState(initialPage)
  const [showAiModal, setShowAiModal] = useState(false)
  const [hasAiKey, setHasAiKey] = useState(false)
  const [showRecent, setShowRecent] = useState(false)
  const [recentSearches, setRecentSearches] = useState<string[]>([])
  const searchRef = useRef<HTMLDivElement>(null)

  const deferredSearch = useDebounce(search, 300)
  const deferredCpv    = useDebounce(cpv, 400)

  // Sync with URL query parameters if they change
  useEffect(() => {
    const urlSource = (searchParams.get("source") as SourceKey | "all") || "all"
    if (urlSource !== source) {
      setSource(urlSource)
    }
  }, [searchParams])

  // Load recent searches on mount
  useEffect(() => {
    setRecentSearches(getRecentSearches())
    setHasAiKey(!!getGeminiKey())
  }, [])

  // Save search when debounced value changes (user finished typing)
  useEffect(() => {
    if (deferredSearch.trim().length >= 3) {
      addRecentSearch(deferredSearch)
      setRecentSearches(getRecentSearches())
    }
  }, [deferredSearch])

  // Close recent searches dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowRecent(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  const isAnacMode = source === "anac"
  const isAllMode  = source === "all"
  // Fetch ANAC quando è selezionato "anac" O "tutte le fonti"
  const needAnac   = isAnacMode || isAllMode
  // Fetch TED/ITA quando NON è "anac" (cioè "all", "ted", sotto-fonti ITA)
  const needTenders = !isAnacMode

  // ── Query string per ANAC (Supabase /api/cig) ─────────────────────────────
  const anacQueryString = useMemo(() => {
    if (!needAnac) return ""
    const params = new URLSearchParams()
    params.set("page", String(page + 1)) // /api/cig uses 1-indexed pages
    params.set("stato", "active")
    if (deferredSearch) params.set("q", deferredSearch)
    if (tipo && tipo !== "all") {
      const contratto = TIPO_TO_CONTRATTO[tipo.toLowerCase()]
      if (contratto) params.set("tipo_contratto", contratto)
    }
    if (importo && importo !== "all") {
      const range = IMPORTO_RANGES[importo]
      if (range?.min != null) params.set("importo_min", String(range.min))
      if (range?.max != null) params.set("importo_max", String(range.max))
    }
    if (scadenza && scadenza !== "all") params.set("scadenza", scadenza)
    if (pubblicazione && pubblicazione !== "all") params.set("pubblicazione", pubblicazione)
    if (deferredCpv.trim()) params.set("cpv", deferredCpv.trim())
    return params.toString()
  }, [needAnac, page, deferredSearch, tipo, importo, scadenza, pubblicazione, deferredCpv])

  const { data: anacData, isLoading: anacLoading, error: anacError, mutate: mutateAnac } = useSWR<CigApiResponse>(
    needAnac ? `/api/cig?${anacQueryString}` : null,
    fetcher,
    { revalidateOnFocus: false, keepPreviousData: true, dedupingInterval: 2000 },
  )

  // Map /api/cig response to TenderItem format
  const anacItems: TenderItem[] = useMemo(() => {
    if (!anacData?.data) return []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return anacData.data.map((row: any) => ({
      id:                  `anac:${row.cig}`,
      cig:                 row.cig ?? null,
      oggetto:             row.oggetto_gara ?? null,
      importo:             row.importo_lotto ?? null,
      stato:               row.stato ?? "active",
      provincia:           row.provincia ?? null,
      data_pubblicazione:  row.data_pubblicazione ?? null,
      data_scadenza:       row.data_scadenza_offerta ?? null,
      tipo_contratto:      row.oggetto_principale_contratto ?? null,
      descrizione_cpv:     row.descrizione_cpv ?? null,
      sources:             "anac",
      link_originale:      row.cig
        ? buildAnacCigUrl(row.cig, row.anac_id_avviso)
        : null,
      stazione_appaltante: row.denominazione_amministrazione_appaltante ?? row.sezione_regionale ?? null,
    }))
  }, [anacData])

  // ── Query string per /api/tenders (TED + ITA) ─────────────────────────────
  const queryString = useMemo(() => {
    if (!needTenders) return ""  // non usato in modalità solo-ANAC
    const params = new URLSearchParams()
    params.set("p", String(page))
    if (deferredSearch)               params.set("q",       deferredSearch)
    if (tipo    && tipo    !== "all") params.set("tipo",    tipo)
    if (importo && importo !== "all") params.set("importo", importo)
    if (scadenza && scadenza !== "all") params.set("scadenza", scadenza)
    if (pubblicazione && pubblicazione !== "all") params.set("pubblicazione", pubblicazione)
    if (source  && source  !== "all") params.set("source",  source)
    if (deferredCpv.trim()) params.set("cpv", deferredCpv.trim())
    return params.toString()
  }, [page, deferredSearch, tipo, importo, scadenza, pubblicazione, source, needTenders, deferredCpv])

  const { data, isLoading: swrLoading, error: swrError, mutate: mutateTenders } = useSWR<TendersResponse>(
    needTenders ? `/api/tenders?${queryString}` : null,
    fetcher,
    { revalidateOnFocus: false, keepPreviousData: true, dedupingInterval: 2000 },
  )

  const currentError = isAnacMode ? anacError : isAllMode ? (anacError || swrError) : swrError

  // ── Dati unificati ─────────────────────────────────────────────────────────
  // In modalità "all": merge ANAC + TED/ITA con ordinamento per scadenza
  const items: TenderItem[] = useMemo(() => {
    if (isAnacMode) {
      return [...anacItems].sort((a, b) => {
        const da = a.data_pubblicazione ?? ""
        const db = b.data_pubblicazione ?? ""
        if (da && db) {
          const cmp = db.localeCompare(da)
          if (cmp !== 0) return cmp
        } else if (da !== db) {
          return da ? -1 : 1
        }
        return 0
      })
    }
    if (!isAllMode) return data?.items || []
    // All mode: merge ANAC + TED/ITA
    const tedItaItems = data?.items || []
    const merged = [...tedItaItems, ...anacItems]
    // Dedup per CIG (ANAC potrebbe avere stessi bandi di TED/ITA)
    const seen = new Set<string>()
    const deduped = merged.filter(item => {
      const key = String(item.cig ?? item.id)
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
    // Rimuovi gare con scadenza passata
    const today = new Date().toISOString().slice(0, 10)
    let active = deduped.filter(item => {
      if (!item.data_scadenza) return true
      return item.data_scadenza >= today
    })
    // BUG 2 FIX: Applica filtro scadenza anche ai bandi ANAC in all-mode
    if (scadenza && scadenza !== "all") {
      const maxDays = parseInt(scadenza, 10)
      if (Number.isFinite(maxDays) && maxDays > 0) {
        active = active.filter(item => {
          const d = daysUntil(item.data_scadenza)
          return d !== null && d >= 0 && d <= maxDays
        })
      }
    }
    // Ordina: ultime 48h sempre in cima, poi scadenza più vicina prima
    active.sort((a, b) => {
      const aNew = isPublishedWithinHours(a.data_pubblicazione, 48)
      const bNew = isPublishedWithinHours(b.data_pubblicazione, 48)
      // Le gare nuove (48h) vanno sempre in cima
      if (aNew !== bNew) return aNew ? -1 : 1
      // Dentro ogni gruppo: scadenza più vicina prima
      const aHas = !!a.data_scadenza
      const bHas = !!b.data_scadenza
      if (aHas && bHas) return a.data_scadenza!.localeCompare(b.data_scadenza!)
      if (aHas !== bHas) return aHas ? -1 : 1
      return (b.data_pubblicazione ?? "").localeCompare(a.data_pubblicazione ?? "")
    })
    return active
  }, [isAnacMode, isAllMode, anacItems, data?.items, scadenza])

  const isLoading = isAnacMode ? anacLoading : isAllMode ? (swrLoading || anacLoading) : swrLoading
  // In all-mode: each API returns ~10 items per page (TED 10, ITA 10, INTL 10) + ANAC 20
  // Use server-side totals for the count, since pagination works server-side per source
  const allModePageSize = 30  // TED(10) + ITA(10) + INTL(10) per page from /api/tenders
  const pageSize  = isAnacMode ? 20 : isAllMode ? allModePageSize : 10
  const total     = isAnacMode
    ? (anacData?.count ?? 0)
    : isAllMode
      ? ((data?.total ?? 0) + (anacData?.count ?? 0))
      : (data?.total ?? 0)
  // In all-mode: use the max of the two sources' page counts to avoid missing items
  const totalPages = isAllMode
    ? Math.max(anacData?.totalPages ?? 0, Math.ceil((data?.total ?? 0) / allModePageSize))
    : total > 0 ? Math.ceil(total / pageSize) : 0

  const resetFilters = useCallback(() => {
    setSearch(""); setTipo(""); setImporto(""); setScadenza(""); setPubblicazione(""); setSource("all"); setCpv(""); setPage(0)
  }, [])

  const handleFilterChange = useCallback(() => setPage(0), [])

  const hasFilters = !!(search || tipo || importo || scadenza || pubblicazione || source !== "all" || cpv)

  const sourceStats = data?.sources?.filter(s => s.count > 0 || s.error)

  return (
    <div className="space-y-6">

      {/* ── Search Bar ── */}
      <div className="flex gap-2">
        <div className="relative flex-1" ref={searchRef}>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            id="gare-search"
            placeholder="Cerca per oggetto, CIG, stazione appaltante…"
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(0) }}
            onFocus={() => setShowRecent(true)}
            className="pl-10 h-11 text-sm sm:text-base"
          />
          {/* Recent Searches Dropdown */}
          {showRecent && !search && recentSearches.length > 0 && (
            <div className="absolute top-full left-0 right-0 z-40 mt-1 bg-card border rounded-lg shadow-lg overflow-hidden">
              <div className="flex items-center justify-between px-3 py-2 border-b bg-muted/30">
                <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                  <History className="h-3 w-3" /> Ricerche recenti
                </span>
                <button
                  onClick={() => { clearRecentSearches(); setRecentSearches([]); setShowRecent(false) }}
                  className="text-xs text-muted-foreground hover:text-destructive transition-colors"
                >
                  Cancella
                </button>
              </div>
              {recentSearches.map((q, i) => (
                <button
                  key={i}
                  onClick={() => { setSearch(q); setShowRecent(false); setPage(0) }}
                  className="w-full text-left px-3 py-2 text-sm hover:bg-muted/50 transition-colors flex items-center gap-2"
                >
                  <Search className="h-3 w-3 text-muted-foreground shrink-0" />
                  <span className="truncate">{q}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <Button size="lg" className="px-4 sm:px-6" onClick={() => setPage(0)}>
          Cerca
        </Button>
      </div>

      {/* ── Filters ── */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 sm:gap-3 sm:items-center">
        <SlidersHorizontal className="h-4 w-4 text-muted-foreground shrink-0" />

        {/* Fonte */}
        <Select
          value={source}
          onValueChange={v => { setSource(v as SourceKey | "all"); handleFilterChange() }}
        >
          <SelectTrigger id="filter-source" className="w-full sm:w-[220px] text-xs sm:text-sm">
            <Globe className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
            <SelectValue placeholder="Tutte le fonti" />
          </SelectTrigger>
          <SelectContent>
            {ALL_SOURCES.map(s => (
              <SelectItem key={s.value} value={s.value}>
                {s.flag && <span className="mr-1.5">{s.flag}</span>}
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Tipo procedura */}
        <Select value={tipo || "all"} onValueChange={v => { setTipo(v === "all" ? "" : v); handleFilterChange() }}>
          <SelectTrigger id="filter-tipo" className="w-full sm:w-[180px] text-xs sm:text-sm">
            <SelectValue placeholder="Tipo procedura" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tipo procedura</SelectItem>
            <SelectItem value="goods">Forniture</SelectItem>
            <SelectItem value="services">Servizi</SelectItem>
            <SelectItem value="works">Lavori</SelectItem>
          </SelectContent>
        </Select>

        {/* Importo */}
        <Select value={importo || "all"} onValueChange={v => { setImporto(v === "all" ? "" : v); handleFilterChange() }}>
          <SelectTrigger id="filter-importo" className="w-full sm:w-[180px] text-xs sm:text-sm">
            <SelectValue placeholder="Valore appalto" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Valore appalto</SelectItem>
            <SelectItem value="< €40.000">{"< €40.000"}</SelectItem>
            <SelectItem value="€40k – €150k">€40k – €150k</SelectItem>
            <SelectItem value="€150k – €1M">€150k – €1M</SelectItem>
            <SelectItem value="€1M – €5M">€1M – €5M</SelectItem>
            <SelectItem value="> €5M">{"> €5M"}</SelectItem>
          </SelectContent>
        </Select>

        {/* Scadenza */}
        <Select value={scadenza || "all"} onValueChange={v => { setScadenza(v === "all" ? "" : v); handleFilterChange() }}>
          <SelectTrigger id="filter-scadenza" className="w-full sm:w-[180px] text-xs sm:text-sm">
            <SelectValue placeholder="Scadenza offerte" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Scadenza offerte</SelectItem>
            <SelectItem value="7">Entro 7 giorni</SelectItem>
            <SelectItem value="30">Entro 30 giorni</SelectItem>
            <SelectItem value="90">Entro 3 mesi</SelectItem>
          </SelectContent>
        </Select>

        {/* Pubblicazione */}
        <Select value={pubblicazione || "all"} onValueChange={v => { setPubblicazione(v === "all" ? "" : v); handleFilterChange() }}>
          <SelectTrigger id="filter-pubblicazione" className="w-full sm:w-[190px] text-xs sm:text-sm">
            <Clock className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
            <SelectValue placeholder="Pubblicazione" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Pubblicazione</SelectItem>
            <SelectItem value="48h">Ultime 48 ore</SelectItem>
            <SelectItem value="7d">Ultimi 7 giorni</SelectItem>
            <SelectItem value="30d">Ultimi 30 giorni</SelectItem>
            <SelectItem value="90d">Ultimi 90 giorni</SelectItem>
          </SelectContent>
        </Select>

        {/* CPV */}
        <div className="relative flex items-center">
          <Input
            id="filter-cpv"
            placeholder="Codice CPV (es. 45)"
            value={cpv}
            inputMode="numeric"
            onChange={e => {
              const onlyDigits = e.target.value.replace(/[^0-9]/g, "")
              setCpv(onlyDigits)
              handleFilterChange()
            }}
            className="w-full sm:w-[185px] text-xs sm:text-sm h-9 pr-6"
          />
          {cpv && (
            <button
              onClick={() => { setCpv(""); setPage(0) }}
              className="absolute right-2 text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Cancella CPV"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={resetFilters} className="text-muted-foreground">
            Cancella filtri
          </Button>
        )}

        {/* AI Settings button */}
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShowAiModal(true)}
          className="ml-auto gap-1.5 text-amber-600 border-amber-200 hover:bg-amber-50 hover:text-amber-700"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {hasAiKey ? "AI attiva" : "Configura AI"}
        </Button>
      </div>

      {/* AI Key Modal */}
      {showAiModal && <AiKeyModal onClose={() => setShowAiModal(false)} onKeyChange={setHasAiKey} />}

      {/* ── ANAC DB Panel ── */}
      {isAnacMode && (
        <AnacDbPanel total={total} isLoading={isLoading} />
      )}

      {/* ── Source Stats (non-ANAC) ── */}
      {!isAnacMode && sourceStats && sourceStats.length > 0 && (
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-xs text-muted-foreground">Fonti attive:</span>
          {sourceStats.map(s => (
            <span key={s.source} className="inline-flex items-center gap-1">
              <SourceBadge source={s.source} />
              <span className="text-xs text-muted-foreground">({s.count})</span>
              {s.error && <span className="text-xs text-destructive ml-1" title={s.error}>⚠</span>}
            </span>
          ))}
        </div>
      )}

      {/* ── Results Count ── */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {isLoading ? (
            <span className="flex items-center gap-2"><Loader2 className="h-3 w-3 animate-spin" /> Caricamento…</span>
          ) : (
            <><span className="font-semibold text-foreground">{total.toLocaleString("it-IT")}</span> gare trovate</>
          )}
        </p>
        {totalPages > 1 && (
          <p className="text-sm text-muted-foreground">
            Pagina <span className="font-medium">{page + 1}</span> di <span className="font-medium">{totalPages.toLocaleString("it-IT")}</span>
          </p>
        )}
      </div>

      {/* ── Error State ── */}
      {currentError && !isLoading && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-center space-y-2">
          <p className="text-sm font-medium text-destructive">
            {currentError instanceof Error ? currentError.message : "Si è verificato un errore nel caricamento delle gare."}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => { if (isAnacMode) mutateAnac(); else mutateTenders(); }}
            className="text-xs"
          >
            Riprova
          </Button>
        </div>
      )}

      {/* ── Tender Cards ── */}
      {items.length === 0 && !isLoading && !currentError && (
        <div className="text-center py-16 text-muted-foreground">
          <FileText className="h-12 w-12 mx-auto mb-4 opacity-30" />
          <p className="text-lg font-medium">Nessuna gara trovata</p>
          <p className="text-sm mt-1">
            {isAnacMode
              ? "Prova a modificare i filtri o verifica la connessione con ANAC"
              : "Prova a modificare i filtri di ricerca"}
          </p>
        </div>
      )}

      <SearchQueryContext.Provider value={deferredSearch}>
      <div className="space-y-4">
        {items.map(tender => (
          <TenderCard key={tender.id} tender={tender} aiEnabled={hasAiKey} />
        ))}
      </div>
      </SearchQueryContext.Provider>

      {/* ── Pagination ── */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-4 border-t gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage(p => Math.max(0, p - 1))}
            disabled={page === 0}
            id="btn-prev-page"
            className="text-xs sm:text-sm"
          >
            <ChevronLeft className="h-4 w-4 mr-0.5 sm:mr-1" />
            <span className="hidden sm:inline">Pagina precedente</span>
            <span className="sm:hidden">Prec</span>
          </Button>
          <span className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">
            {page + 1} / {totalPages.toLocaleString("it-IT")}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
            disabled={page >= totalPages - 1}
            id="btn-next-page"
            className="text-xs sm:text-sm"
          >
            <span className="hidden sm:inline">Pagina successiva</span>
            <span className="sm:hidden">Succ</span>
            <ChevronRight className="h-4 w-4 ml-0.5 sm:ml-1" />
          </Button>
        </div>
      )}
    </div>
  )
}

// ─── Tender Card Component ────────────────────────────────────────────────────

function getCigCode(cig: CigLotto[] | string | null): string {
  if (!cig) return "—"
  if (typeof cig === "string") return cig
  if (Array.isArray(cig) && cig.length > 0) return cig[0].cig
  return "—"
}

function getLotti(cig: CigLotto[] | string | null): CigLotto[] {
  if (Array.isArray(cig)) return cig
  return []
}

function TenderCard({ tender, aiEnabled }: { tender: TenderItem; aiEnabled: boolean }) {
  const searchQuery = useContext(SearchQueryContext)
  const days     = daysUntil(tender.data_scadenza)
  const isActive = tender.stato === "active" || (days !== null && days > 0) || tender.sources === "anac"
  const isNew    = isPublishedWithinHours(tender.data_pubblicazione, 48)
  const cigCode  = getCigCode(tender.cig)
  const lotti    = getLotti(tender.cig)

  const src = tender.sources as SourceKey
  const sourceUrl = tender.link_originale ?? (
    src === "ted"
      ? `https://ted.europa.eu/it/notice/-/detail/${cigCode}`
      : undefined  // no fallback link for ITA/ANAC/international sources without link_originale
  )

  // Only show CPV badge if value contains digits (real CPV code like "45000000-7")
  // Old ANAC Superset sync stored text labels — these are NOT valid CPV codes
  const cpvCodes = (() => {
    const raw = tender.descrizione_cpv
    if (!raw) return null
    return /\d/.test(raw) ? raw : null
  })()

  // Country flag emoji lookup
  const COUNTRY_FLAGS: Record<string, string> = {
    IT: "🇮🇹", FR: "🇫🇷", US: "🇺🇸", GB: "🇬🇧", EU: "🇪🇺", DE: "🇩🇪", ES: "🇪🇸",
    NL: "🇳🇱", BE: "🇧🇪", AT: "🇦🇹", PT: "🇵🇹", PL: "🇵🇱", SE: "🇸🇪", DK: "🇩🇰",
    FI: "🇫🇮", IE: "🇮🇪", GR: "🇬🇷", CZ: "🇨🇿", RO: "🇷🇴", HU: "🇭🇺", LU: "🇱🇺",
    CA: "🇨🇦", CH: "🇨🇭", NO: "🇳🇴",
  }
  const countryCode = tender.country?.toUpperCase()
  const countryFlag = countryCode ? COUNTRY_FLAGS[countryCode] ?? null : null

  return (
    <div
      className={cn(
        "border rounded-xl p-3 sm:p-5 bg-card hover:shadow-md transition-shadow space-y-2 sm:space-y-3",
        isNew && "border-primary/40 bg-primary/[0.03] ring-1 ring-primary/10 shadow-sm dark:border-primary/30 dark:bg-primary/[0.04]",
      )}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-center gap-2">
        {isNew && (
          <Badge className="gap-1 bg-primary/10 text-primary border-primary/20 font-semibold text-xs px-2 py-0.5 dark:text-primary dark:border-primary/30">
            <Clock className="h-3 w-3" />
            NUOVO 48H
          </Badge>
        )}
        {isActive && (
          <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-700 font-medium text-xs px-2 py-0.5">
            ● ATTIVA
          </Badge>
        )}
        {/* Badge paese */}
        {countryCode && countryCode !== "IT" && (
          <Badge variant="outline" className="text-xs font-medium px-2 py-0.5">
            {countryFlag && <span className="mr-1">{countryFlag}</span>}
            {countryCode}
          </Badge>
        )}
        {/* Badge fonte colorato */}
        <SourceBadge source={tender.sources} />
        {cpvCodes && (
          <Badge variant="outline" className="font-mono text-[10px] sm:text-xs max-w-[180px] sm:max-w-[240px] truncate dark:text-muted-foreground" title={cpvCodes}>
            CPV: {cpvCodes}
          </Badge>
        )}
        {/* Badge PNRR (solo ANAC) */}
        {(tender as NormalizedTender & { flag_pnrr_pnc?: string }).flag_pnrr_pnc === "Sì" && (
          <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-700 text-xs font-medium">
            PNRR/PNC
          </Badge>
        )}
      </div>

      {/* Title */}
      <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="block group">
        <h2 className="text-base font-semibold leading-snug group-hover:text-primary transition-colors">
          <HighlightText text={tender.oggetto || "—"} query={searchQuery} />
        </h2>
      </a>

      {/* CIG / Location */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {lotti.length > 1 ? (
          <span className="text-xs">
            <span className="font-medium">{lotti.length} lotti</span> — CIG:{" "}
            {lotti.slice(0, 2).map(l => l.cig).join(", ")}
            {lotti.length > 2 && ` +${lotti.length - 2}`}
          </span>
        ) : (
          <span className="font-mono text-xs">{tender.sources === "ted" ? "N. TED" : ["intl", "boamp", "contracts_finder", "grants_gov", "ec_funding"].includes(tender.sources) ? "Rif." : "CIG"}: {cigCode}</span>
        )}
        {tender.provincia && (
          <span className="flex items-center gap-1">
            <MapPin className="h-3 w-3" />
            {tender.provincia}
          </span>
        )}
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2 border-t border-dashed">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground font-medium mb-0.5">Valore stimato</p>
          <p className="font-semibold text-sm flex items-center gap-1">
            <Euro className="h-3 w-3 text-muted-foreground" />
            {formatCurrency(tender.importo) ?? "—"}
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground font-medium mb-0.5">Scadenza offerte</p>
          <div className="space-y-0.5">
            <p className="font-medium text-sm">{formatDate(tender.data_scadenza) ?? "—"}</p>
            <ScadenzaBadge data={tender.data_scadenza} />
          </div>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground font-medium mb-0.5">Stazione appaltante</p>
          <p className="font-medium text-sm truncate" title={tender.stazione_appaltante ?? undefined}>
            {tender.stazione_appaltante ?? "—"}
          </p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground font-medium mb-0.5">Pubblicato il</p>
          <p className={cn("font-medium text-sm", isNew && "text-primary dark:text-primary")}>
            {formatDate(tender.data_pubblicazione) ?? "—"}
          </p>
        </div>
      </div>

      {/* Footer */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1 sm:gap-0 pt-1">
        <span className="text-xs text-muted-foreground flex items-center gap-1">
          <Building2 className="h-3 w-3" />
          {tender.stazione_appaltante ?? "Stazione appaltante n.d."}
        </span>
        <a
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          Apri fonte <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      {/* AI Analysis */}
      <AiAnalysisPanel tender={tender} sourceUrl={sourceUrl} enabled={aiEnabled} />
    </div>
  )
}
