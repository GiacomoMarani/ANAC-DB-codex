// Regole comuni a sync-esiti.mjs (file mensili) e load-esiti-storico.mjs (archivio locale).

/** Lotti con esito: da 40.000 € in su. Storico vincite: da 500.000 € in su. */
export const SOGLIA_ESITI = 40000
export const SOGLIA_VINCITE = 500000

/** Nome dell'ente senza punteggiatura: ANAC scrive "PER L'ATTRAZIONE" e "PER L ATTRAZIONE". Uguale in lib/esiti.ts. */
export const chiaveEnte = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim()

/** Un ribasso conta solo se c'è anche il numero di offerte: senza, lo zero è un dato mancante. */
export const esitoUtile = (ribasso, offerte) => offerte > 0 && ribasso > 0 && ribasso <= 100

/** Nomi dei vincitori (cf → denominazione). Le persone fisiche, con CF di 16 caratteri, non si nominano. */
export function nomiVincitori(v) {
  const nomi = [...v].map(([cf, n]) => /^[A-Z]{6}\d/i.test(cf) ? "Professionista" : (n ?? "").replace(/\s+/g, " ").trim()).filter(Boolean)
  const p = n => n === "Professionista"
  return [...new Set(nomi)].sort((a, b) => p(a) - p(b)).slice(0, 4).join(", ").slice(0, 200) || null
}

export function rigaEsito(r) {
  const ente = chiaveEnte(r.ente), centrale = r.delegata ? chiaveEnte(r.delegata) : null
  return {
    cig: r.cig, ente_key: ente, centrale_key: centrale === ente ? null : centrale, divisione: r.cpv.slice(0, 2),
    oggetto: r.oggetto.replace(/\s+/g, " ").trim().slice(0, 120), importo_lotto: r.importo_lotto,
    importo_aggiudicazione: r.importo_aggiudicazione ?? null, ribasso: Math.round(r.ribasso * 100) / 100, offerte: r.offerte,
    minor_prezzo: r.criterio ? /MINOR PREZZO/i.test(r.criterio) : null, data: r.data, vincitori: r.vincitori,
  }
}
