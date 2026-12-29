// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
import Link from "next/link"
import { notFound, permanentRedirect } from "next/navigation"
import type { Metadata } from "next"
import { SiteNav } from "@/components/site-nav"
import { EsitiEnteSection } from "@/components/esiti-ente"
import { JsonLd, breadcrumb, SITE_URL } from "@/components/json-ld"
import {
  getGara, getGareAperte, getDivisione, piuRecenti, unaPerProcedura, fmtEuro, fmtData, pvlUrl, type Gara,
} from "@/lib/cpv-gare"
import { getEsitiEnte } from "@/lib/esiti"

export const revalidate = 21600 // 6h, come il sync ANAC PVL

// Nessuna pagina al build: ogni scheda è generata alla prima visita e poi tenuta in cache (ISR)
export async function generateStaticParams() {
  return []
}

type Props = { params: Promise<{ cig: string }> }

function cigValido(cig: string): boolean {
  return /^[A-Z0-9]{10}$/i.test(cig)
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { cig } = await params
  if (!cigValido(cig)) return {}
  const g = await getGara(cig.toUpperCase())
  if (!g) return {}
  const titolo = g.oggetto ?? g.cpvLabel ?? `Gara ${g.cig}`
  return {
    title: `${titolo.slice(0, 90)} — CIG ${g.cig} — Tender AI DB`,
    description: [g.stazione, g.provincia ?? g.regione, `importo ${fmtEuro(g.importo)}`, `CIG ${g.cig}`,
      g.dataScadenza ? `offerte entro il ${fmtData(g.dataScadenza)}` : null].filter(Boolean).join(" · "),
    alternates: { canonical: `/gara/${g.cig}` },
  }
}

export default async function GaraPage({ params }: Props) {
  const { cig } = await params
  if (!cigValido(cig)) notFound()
  // Un solo URL per gara (SEO): /gara/be1c909df7 → /gara/BE1C909DF7
  if (cig !== cig.toUpperCase()) permanentRedirect(`/gara/${cig.toUpperCase()}`)
  const g = await getGara(cig)
  if (!g) notFound()

  // Altre procedure (non altri lotti della stessa gara), una riga per procedura
  const aperte = unaPerProcedura(
    (await getGareAperte()).filter(x => x.cig !== g.cig && (!g.anacIdAvviso || x.anacIdAvviso !== g.anacIdAvviso)),
  )
  const stessaStazione = g.stazione ? aperte.filter(x => x.stazione === g.stazione) : []
  const simili = g.divisione
    ? piuRecenti(
        aperte.filter(x => x.divisione === g.divisione && x.stazione !== g.stazione),
        60,
      )
        // stessa regione prima, poi le altre
        .sort((a, b) => Number(b.regione === g.regione) - Number(a.regione === g.regione))
        .slice(0, 6)
    : []
  const esiti = g.stazione && g.divisione ? await getEsitiEnte(g.stazione, g.divisione) : null
  const scaduta = g.dataScadenza ? g.dataScadenza < new Date().toISOString().slice(0, 10) : false
  const fonte = pvlUrl(g.anacIdAvviso)

  // schema.org Demand = annuncio pubblico di un'organizzazione che cerca beni o servizi: è il tipo
  // più vicino a un bando di gara. La stazione appaltante è collegata con "seeks".
  const garaUrl = `${SITE_URL}/gara/${g.cig}`
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Demand",
        "@id": `${garaUrl}#gara`,
        name: g.oggetto ?? g.cpvLabel ?? `Gara ${g.cig}`,
        identifier: { "@type": "PropertyValue", propertyID: "CIG", value: g.cig },
        url: garaUrl,
        ...(fonte ? { sameAs: fonte } : {}),
        ...(g.dataPubblicazione ? { availabilityStarts: g.dataPubblicazione } : {}),
        ...(g.dataScadenza ? { availabilityEnds: g.dataScadenza } : {}),
        ...(g.importo != null ? { priceSpecification: { "@type": "PriceSpecification", price: g.importo, priceCurrency: "EUR" } } : {}),
        ...(g.provincia || g.regione ? { eligibleRegion: { "@type": "Place", name: [g.provincia, g.regione, "Italia"].filter(Boolean).join(", ") } } : {}),
        ...(g.cpvCode || g.cpvLabel ? { itemOffered: { "@type": "Service", name: g.cpvLabel ?? g.cpvCode, ...(g.cpvCode ? { category: `CPV ${g.cpvCode}` } : {}) } } : {}),
      },
      ...(g.stazione ? [{ "@type": "Organization", name: g.stazione, seeks: { "@id": `${garaUrl}#gara` } }] : []),
      breadcrumb([
        ["Gare", "/gare"],
        ...(g.divisione ? [[`CPV ${g.divisione}`, `/codici-cpv/${g.divisione}`] as [string, string]] : []),
        [`CIG ${g.cig}`, `/gara/${g.cig}`],
      ]),
    ],
  }

  const campi: [string, React.ReactNode][] = [
    ["CIG", <span key="c" className="font-mono">{g.cig}</span>],
    ["Stazione appaltante", g.stazione ?? "—"],
    ["Provincia", g.provincia ?? (g.regione ? "—" : g.luogo ?? "—")],
    ["Regione", g.regione ?? "—"],
    ["Importo a base di gara", fmtEuro(g.importo)],
    ["Tipo di contratto", g.natura ?? "—"],
    ["Pubblicazione", fmtData(g.dataPubblicazione)],
    ["Scadenza offerte", <span key="s" className={scaduta ? "text-destructive" : ""}>{fmtData(g.dataScadenza)}{scaduta ? " (scaduta)" : ""}</span>],
    ["CPV", g.cpvCode
      ? <Link key="p" href={`/codici-cpv/${g.divisione}`} className="text-primary hover:underline">{g.cpvCode} · {g.cpvLabel}</Link>
      : (g.cpvLabel ?? "—")],
  ]

  return (
    <div className="min-h-[100dvh] bg-background flex flex-col">
      <SiteNav variant="cpv" />
      <JsonLd data={jsonLd} />

      <main className="container mx-auto px-4 sm:px-6 py-8 sm:py-12 max-w-4xl flex-1 space-y-10">
        <nav className="text-xs text-muted-foreground">
          <Link href="/gare" className="hover:underline">Gare</Link>
          {g.divisione && <> › <Link href={`/codici-cpv/${g.divisione}`} className="hover:underline">CPV {g.divisione}</Link></>}
          {g.regione && <> › {g.regione}</>}
          {g.provincia && <> › {g.provincia}</>}
        </nav>

        <header className="space-y-3">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-snug">
            {g.oggetto ?? g.cpvLabel ?? `Gara ${g.cig}`}
          </h1>
          <p className="text-muted-foreground">
            {[g.provincia ?? g.regione, `importo ${fmtEuro(g.importo)}`, `CIG ${g.cig}`,
              g.dataScadenza ? `offerte entro il ${fmtData(g.dataScadenza)}` : null].filter(Boolean).join(" · ")}
          </p>
          {fonte && (
            <a href={fonte} target="_blank" rel="noopener noreferrer"
               className="inline-block text-sm font-medium text-primary hover:underline">
              Scheda sulla fonte ufficiale (ANAC) ↗
            </a>
          )}
        </header>

        <dl className="grid sm:grid-cols-2 border rounded-xl divide-y sm:divide-y-0">
          {campi.map(([k, v]) => (
            <div key={k} className="p-3.5 sm:border-b">
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="text-sm font-medium mt-0.5">{v}</dd>
            </div>
          ))}
        </dl>

        {esiti && <EsitiEnteSection dati={esiti} divisione={g.divisione!} />}

        {g.stazione && (
          <section className="space-y-3">
            <h2 className="text-xl font-bold">La stazione appaltante</h2>
            <p className="text-sm text-muted-foreground">
              {g.stazione} {stessaStazione.length > 0
                ? <>ha {stessaStazione.length === 1 ? "un'altra gara aperta" : `altre ${stessaStazione.length} gare aperte`} su Tender AI DB.</>
                : <>non ha altre gare aperte al momento.</>}
            </p>
            {stessaStazione.length > 0 && <ListaGare gare={piuRecenti(stessaStazione, 6)} />}
          </section>
        )}

        {simili.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xl font-bold">Gare simili aperte</h2>
            <p className="text-sm text-muted-foreground">
              Stessa divisione CPV {g.divisione} ({(await getDivisione(g.divisione!))?.label}), prima quelle nella stessa regione.
            </p>
            <ListaGare gare={simili} conStazione />
          </section>
        )}

        <section className="flex flex-wrap gap-2 text-sm">
          {g.divisione && (
            <Link href={`/codici-cpv/${g.divisione}`} className="px-3 py-1.5 rounded-md border hover:border-primary/50">
              Gare con CPV {g.divisione}
            </Link>
          )}
          <Link href="/codici-cpv" className="px-3 py-1.5 rounded-md border hover:border-primary/50">Codici CPV</Link>
          <Link href="/gare" className="px-3 py-1.5 rounded-md border hover:border-primary/50">Tutti i bandi di gara</Link>
        </section>
      </main>
    </div>
  )
}

function ListaGare({ gare, conStazione }: { gare: Gara[]; conStazione?: boolean }) {
  return (
    <ul className="divide-y border rounded-xl">
      {gare.map(x => (
        <li key={x.cig} className="p-3.5">
          <Link href={`/gara/${x.cig}`} className="text-sm font-medium hover:text-primary line-clamp-2">
            {x.oggetto ?? x.cpvLabel ?? x.cig}
          </Link>
          <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
            {[conStazione ? x.stazione : null, fmtEuro(x.importo), `scadenza ${fmtData(x.dataScadenza)}`].filter(Boolean).join(" · ")}
          </p>
        </li>
      ))}
    </ul>
  )
}
