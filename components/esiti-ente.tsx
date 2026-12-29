// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
import { fmtData, fmtEuro } from "@/lib/cpv-gare"
import type { EsitiEnte, Regola } from "@/lib/esiti"

const REGOLE: Record<Regola, string> = {
  quota35: "Solo sul 35% dell'importo",
  intero: "Sull'intero importo",
  invariato: "Importo invariato (accordi quadro)",
  altro: "Non riconducibile",
}
const IN_TABELLA = 10

const num = (v: number, d = 1) => v.toLocaleString("it-IT", { maximumFractionDigits: d })
const pct = (v: number | null, d = 1) => (v == null ? "—" : `${num(v, d)}%`)

/** Esiti passati dell'ente: ribasso dichiarato e calo effettivo, divisi per come agisce il ribasso. */
export function EsitiEnteSection({ dati, divisione }: { dati: EsitiEnte; divisione: string }) {
  const { esiti, gruppi, offerteMediana, unaSolaOfferta, dal } = dati
  const riquadri: [string, string][] = [
    [String(esiti.length), "gare con esito"],
    [num(offerteMediana), "offerte ammesse (mediana)"],
    [`${unaSolaOfferta}%`, "gare con una sola offerta"],
  ]
  const recenti = esiti.slice(0, IN_TABELLA)
  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-xl font-bold">Come sono finite le gare di questo ente</h2>
        <p className="text-sm text-muted-foreground">
          Gare con CPV {divisione} aggiudicate dal {fmtData(dal)}, da 40.000 € in su, affidamenti diretti esclusi.
          Comprende le gare svolte per conto di altri enti.
        </p>
      </div>

      <dl className="grid grid-cols-3 gap-3">
        {riquadri.map(([v, k]) => (
          <div key={k} className="border rounded-xl p-3.5 flex flex-col-reverse justify-end">
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="text-2xl font-bold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="border rounded-xl overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-xs text-muted-foreground text-left">
            <tr className="border-b">
              <th className="p-3 font-medium">Come agisce il ribasso</th>
              <th className="p-3 font-medium text-right">Gare</th>
              <th className="p-3 font-medium text-right">Ribasso mediano</th>
              <th className="p-3 font-medium text-right">Min–max</th>
              <th className="p-3 font-medium text-right">Calo dell&apos;importo</th>
              <th className="p-3 font-medium text-right">Offerte</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {gruppi.map(g => (
              <tr key={g.regola}>
                <td className="p-3 font-medium">{REGOLE[g.regola]}</td>
                <td className="p-3 text-right">{g.gare}</td>
                <td className="p-3 text-right font-semibold">{pct(g.ribasso)}</td>
                <td className="p-3 text-right whitespace-nowrap">{num(g.min)}–{pct(g.max)}</td>
                <td className="p-3 text-right">{pct(g.calo)}</td>
                <td className="p-3 text-right">{num(g.offerte)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-muted-foreground">
        Lo stesso ribasso può pesare in modo molto diverso: se agisce solo sul 35% dell&apos;importo, il 100% lo riduce al massimo del 35%.
        Quale regola vale per questa gara è scritto nel disciplinare.
      </p>

      <div className="border rounded-xl overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <caption className="sr-only">Le gare più recenti con esito</caption>
          <thead className="text-xs text-muted-foreground text-left">
            <tr className="border-b">
              <th className="p-3 font-medium">Gara</th>
              <th className="p-3 font-medium text-right hidden sm:table-cell">Importo</th>
              <th className="p-3 font-medium text-right">Offerte</th>
              <th className="p-3 font-medium text-right">Ribasso</th>
              <th className="p-3 font-medium text-right">Calo</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {recenti.map(e => (
              <tr key={e.cig} className="align-top">
                <td className="p-3 sm:min-w-64">
                  <span className="line-clamp-2">{e.oggetto || e.cig}</span>
                  <span className="block text-xs text-muted-foreground mt-0.5">
                    <span className="sm:hidden">{fmtEuro(e.importo)} · </span>{fmtData(e.data)} · <span className="font-mono">{e.cig}</span>{e.vincitori ? ` · vinta da ${e.vincitori}` : ""}
                  </span>
                </td>
                <td className="p-3 text-right whitespace-nowrap hidden sm:table-cell">{fmtEuro(e.importo)}</td>
                <td className="p-3 text-right">{e.offerte}</td>
                <td className="p-3 text-right font-semibold">{pct(e.ribasso, 2)}</td>
                <td className="p-3 text-right">{e.regola === "invariato" ? "—" : pct(e.calo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        {esiti.length > IN_TABELLA && `Le ${IN_TABELLA} più recenti su ${esiti.length}. `}
        Elaborazione su open data ANAC (CC BY-SA 4.0), aggiornati ogni mese. Gli enti comunicano gli esiti in ritardo e non sempre il ribasso.
        La regola è dedotta confrontando ribasso e importi. Sono gare già chiuse, non una previsione.
      </p>
    </section>
  )
}
