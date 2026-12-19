// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
import Link from "next/link"
import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { SiteNav } from "@/components/site-nav"
import { JsonLd, breadcrumb, SITE_URL } from "@/components/json-ld"
import {
  getDivisioni, getDivisione, getGareAperte, countBy, piuRecenti, unaPerProcedura, fmtEuro, fmtData,
} from "@/lib/cpv-gare"

export const revalidate = 21600 // 6h, come il sync ANAC PVL
export const dynamicParams = false // solo le divisioni note: le altre sono 404

export async function generateStaticParams() {
  return (await getDivisioni()).map(d => ({ divisione: d.code }))
}

type Props = { params: Promise<{ divisione: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { divisione } = await params
  const label = (await getDivisione(divisione))?.label
  if (!label) return {}
  return {
    title: `Bandi di gara CPV ${divisione}: ${label} — Tender AI DB`,
    description: `Gare d'appalto aperte con codici CPV ${divisione} (${label}): stazioni appaltanti più attive, codici più usati, regioni e ultime gare.`,
    alternates: { canonical: `/codici-cpv/${divisione}` },
  }
}

export default async function DivisionePage({ params }: Props) {
  const { divisione } = await params
  const [divisioni, tutte] = await Promise.all([getDivisioni(), getGareAperte()])
  const label = divisioni.find(d => d.code === divisione)?.label
  if (!label) notFound()

  const lotti = tutte.filter(g => g.divisione === divisione)
  const gare = unaPerProcedura(lotti)

  const stazioni = countBy(gare, g => g.stazione).slice(0, 5)
  const codici = countBy(lotti, g => g.cpvCode).slice(0, 12)
  const labelCodice = new Map(lotti.map(g => [g.cpvCode, g.cpvLabel]))
  const cpvLabelOf = (code: string) => labelCodice.get(code) ?? null
  const regioni = countBy(gare, g => g.regione)
  const recenti = piuRecenti(gare, 20)
  const importoTot = lotti.reduce((s, g) => s + (g.importo ?? 0), 0)

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: `Bandi di gara CPV ${divisione}: ${label}`,
        url: `${SITE_URL}/codici-cpv/${divisione}`,
        about: { "@type": "DefinedTerm", name: label, termCode: divisione, inDefinedTermSet: "CPV 2008 (Regolamento CE 213/2008)" },
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: gare.length,
          itemListElement: recenti.map((g, i) => ({
            "@type": "ListItem",
            position: i + 1,
            url: `${SITE_URL}/gara/${g.cig}`,
            name: g.oggetto ?? g.cpvLabel ?? `Gara ${g.cig}`,
          })),
        },
      },
      breadcrumb([["Codici CPV", "/codici-cpv"], [`CPV ${divisione}`, `/codici-cpv/${divisione}`]]),
    ],
  }
  const idx = divisioni.findIndex(d => d.code === divisione)
  const vicine = divisioni.slice(Math.max(0, idx - 3), idx + 4).filter(d => d.code !== divisione)
  const oggi = new Date().toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" })

  return (
    <div className="min-h-[100dvh] bg-background flex flex-col">
      <SiteNav variant="cpv" />
      <JsonLd data={jsonLd} />

      <section className="border-b border-border">
        <div className="container mx-auto px-4 sm:px-6 py-10 sm:py-14 max-w-5xl space-y-4">
          <nav className="text-xs text-muted-foreground">
            <Link href="/" className="hover:underline">Home</Link> /{" "}
            <Link href="/codici-cpv" className="hover:underline">Codici CPV</Link> / CPV {divisione}
          </nav>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
            Bandi di gara CPV {divisione}: {label}
          </h1>
          <p className="text-muted-foreground max-w-[65ch]">
            Le gare d&apos;appalto italiane aperte con codici CPV che iniziano con {divisione}: i numeri aggiornati,
            i codici più usati, gli enti e le regioni più attivi e le ultime gare pubblicate.
          </p>
          <a href="#gare" className="inline-block text-sm font-medium text-primary hover:underline">Vedi le gare aperte ↓</a>
        </div>
      </section>

      <main className="container mx-auto px-4 sm:px-6 py-8 max-w-5xl flex-1 space-y-10">
        {/* Numeri */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold">CPV {divisione} in numeri</h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <Stat value={gare.length.toLocaleString("it-IT")} label="gare aperte oggi" />
            <Stat value={fmtEuro(importoTot)} label="valore complessivo stimato" />
            <Stat
              value={stazioni[0] ? stazioni[0][1].toLocaleString("it-IT") : "—"}
              label={stazioni[0] ? `dalla prima stazione appaltante (${stazioni[0][0]})` : "nessuna stazione appaltante"}
            />
          </div>
          {stazioni.length > 0 && (
            <div className="border rounded-xl p-4">
              <h3 className="text-sm font-semibold mb-3">Le stazioni appaltanti più attive con CPV {divisione}</h3>
              <ol className="space-y-1.5 text-sm">
                {stazioni.map(([nome, n], i) => (
                  <li key={nome} className="flex justify-between gap-4">
                    <span>{i + 1}. {nome}</span>
                    <span className="text-muted-foreground tabular-nums shrink-0">{n} gare</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Fonte: ANAC Pubblicità Legale (PVL), gare con termine per le offerte non ancora scaduto. Una gara divisa
            in lotti conta una volta ({lotti.length.toLocaleString("it-IT")} lotti/CIG in totale). Aggiornato al {oggi}.
          </p>
        </section>

        {/* Ultime gare */}
        <section id="gare" className="space-y-4 scroll-mt-20">
          <h2 className="text-xl font-bold">Le ultime gare aperte per il CPV {divisione}</h2>
          {recenti.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nessuna gara aperta al momento per questa divisione.</p>
          ) : (
            <ul className="divide-y border rounded-xl">
              {recenti.map(g => (
                <li key={g.cig} className="p-4 space-y-1">
                  <p className="text-xs text-muted-foreground">
                    {[g.provincia ?? g.regione, g.stazione].filter(Boolean).join(" · ")}
                  </p>
                  <Link href={`/gara/${g.cig}`} className="font-medium leading-snug hover:text-primary line-clamp-2">
                    {g.oggetto ?? g.cpvLabel ?? g.cig}
                  </Link>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {fmtEuro(g.importo)} · Scade {fmtData(g.dataScadenza)}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {gare.length > recenti.length && (
            <Link href="/gare" className="inline-block text-sm font-medium text-primary hover:underline">
              Cerca tra tutte le {gare.length.toLocaleString("it-IT")} gare →
            </Link>
          )}
        </section>

        {/* Codici più usati */}
        {codici.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xl font-bold">I codici CPV {divisione} più usati</h2>
            <p className="text-sm text-muted-foreground">Lotti (CIG) aperti che riportano il codice.</p>
            <table className="w-full text-sm border rounded-xl overflow-hidden">
              <thead className="bg-muted/50 text-left">
                <tr><th className="p-2.5">Codice</th><th className="p-2.5">Descrizione</th><th className="p-2.5 text-right">Lotti</th></tr>
              </thead>
              <tbody className="divide-y">
                {codici.map(([code, n]) => (
                  <tr key={code}>
                    <td className="p-2.5 font-mono">{code}</td>
                    <td className="p-2.5">{cpvLabelOf(code)}</td>
                    <td className="p-2.5 text-right tabular-nums">{n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Per regione */}
        {regioni.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xl font-bold">Per regione</h2>
            <div className="flex flex-wrap gap-2">
              {regioni.map(([r, n]) => (
                <span key={r} className="px-3 py-1.5 rounded-md border bg-card text-sm">
                  {r} <span className="font-semibold tabular-nums">{n}</span>
                </span>
              ))}
            </div>
          </section>
        )}

        {/* FAQ */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold">Domande frequenti</h2>
          <Faq q={`Che cosa comprende il codice CPV ${divisione}?`}>
            Nel Vocabolario comune per gli appalti pubblici (CPV 2008) la divisione {divisione} corrisponde a
            «{label}». Comprende tutti i codici a otto cifre che iniziano con {divisione}
            {codici.length > 0 && <>; i più usati nelle gare aperte sono {codici.slice(0, 3).map(([c]) => `${c} (${cpvLabelOf(c)})`).join(", ")}</>}.
          </Faq>
          <Faq q={`Quante gare con CPV ${divisione} sono aperte?`}>
            Al {oggi} ci sono {gare.length.toLocaleString("it-IT")} gare con codici CPV {divisione} e termine
            per le offerte ancora aperto.
          </Faq>
          {stazioni.length > 0 && (
            <Faq q={`Quali enti pubblicano più gare con CPV ${divisione}?`}>
              Tra le gare aperte: {stazioni.slice(0, 3).map(([s, n]) => `${s} (${n})`).join(", ")}.
            </Faq>
          )}
          {regioni.length > 0 && (
            <Faq q="In quali regioni si concentrano?">
              Tra le gare aperte: {regioni.slice(0, 3).map(([r, n]) => `${r} (${n})`).join(", ")}.
            </Faq>
          )}
        </section>

        {/* Altre divisioni */}
        <section className="space-y-3">
          <h2 className="text-xl font-bold">Altre divisioni CPV</h2>
          <div className="flex flex-wrap gap-2 text-sm">
            <Link href="/codici-cpv" className="px-3 py-1.5 rounded-md border hover:border-primary/50">Tutti i codici CPV</Link>
            {vicine.map(d => (
              <Link key={d.code} href={`/codici-cpv/${d.code}`} className="px-3 py-1.5 rounded-md border hover:border-primary/50">
                CPV {d.code} · {d.label}
              </Link>
            ))}
          </div>
        </section>
      </main>
    </div>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="border rounded-xl p-4">
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  )
}

function Faq({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="font-semibold">{q}</h3>
      <p className="text-sm text-muted-foreground mt-1">{children}</p>
    </div>
  )
}
