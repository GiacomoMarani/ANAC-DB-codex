// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d

/**
 * Province e regioni italiane. Il campo `provincia` della tabella cig contiene
 * valori eterogenei dalla PVL (provincia, regione NUTS, a volte il comune):
 * resolveLuogo() li riconduce a provincia/regione quando possibile.
 */

export const REGIONI = [
  "Abruzzo", "Basilicata", "Calabria", "Campania", "Emilia-Romagna", "Friuli-Venezia Giulia",
  "Lazio", "Liguria", "Lombardia", "Marche", "Molise", "Piemonte", "Puglia", "Sardegna",
  "Sicilia", "Toscana", "Trentino-Alto Adige", "Umbria", "Valle d'Aosta", "Veneto",
] as const

const PROVINCE: Record<string, string[]> = {
  "Abruzzo": ["Chieti", "L'Aquila", "Pescara", "Teramo"],
  "Basilicata": ["Matera", "Potenza"],
  "Calabria": ["Catanzaro", "Cosenza", "Crotone", "Reggio Calabria", "Vibo Valentia"],
  "Campania": ["Avellino", "Benevento", "Caserta", "Napoli", "Salerno"],
  "Emilia-Romagna": ["Bologna", "Ferrara", "Forlì-Cesena", "Modena", "Parma", "Piacenza", "Ravenna", "Reggio Emilia", "Rimini"],
  "Friuli-Venezia Giulia": ["Gorizia", "Pordenone", "Trieste", "Udine"],
  "Lazio": ["Frosinone", "Latina", "Rieti", "Roma", "Viterbo"],
  "Liguria": ["Genova", "Imperia", "La Spezia", "Savona"],
  "Lombardia": ["Bergamo", "Brescia", "Como", "Cremona", "Lecco", "Lodi", "Mantova", "Milano", "Monza e della Brianza", "Pavia", "Sondrio", "Varese"],
  "Marche": ["Ancona", "Ascoli Piceno", "Fermo", "Macerata", "Pesaro e Urbino"],
  "Molise": ["Campobasso", "Isernia"],
  "Piemonte": ["Alessandria", "Asti", "Biella", "Cuneo", "Novara", "Torino", "Verbano-Cusio-Ossola", "Vercelli"],
  "Puglia": ["Bari", "Barletta-Andria-Trani", "Brindisi", "Foggia", "Lecce", "Taranto"],
  "Sardegna": ["Cagliari", "Nuoro", "Oristano", "Sassari", "Sud Sardegna"],
  "Sicilia": ["Agrigento", "Caltanissetta", "Catania", "Enna", "Messina", "Palermo", "Ragusa", "Siracusa", "Trapani"],
  "Toscana": ["Arezzo", "Firenze", "Grosseto", "Livorno", "Lucca", "Massa-Carrara", "Pisa", "Pistoia", "Prato", "Siena"],
  "Trentino-Alto Adige": ["Bolzano", "Trento"],
  "Umbria": ["Perugia", "Terni"],
  "Valle d'Aosta": ["Aosta"],
  "Veneto": ["Belluno", "Padova", "Rovigo", "Treviso", "Venezia", "Verona", "Vicenza"],
}

export function normGeo(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim()
}

const PROV_INDEX = new Map<string, { provincia: string; regione: string }>()
const REG_INDEX = new Map<string, string>()

for (const [regione, province] of Object.entries(PROVINCE)) {
  REG_INDEX.set(normGeo(regione), regione)
  for (const p of province) PROV_INDEX.set(normGeo(p), { provincia: p, regione })
}
// Varianti frequenti nei dati PVL / NUTS
const ALIAS_PROV: Record<string, string> = {
  "monza e brianza": "Monza e della Brianza", "monza": "Monza e della Brianza",
  "forli": "Forlì-Cesena", "pesaro": "Pesaro e Urbino", "massa carrara": "Massa-Carrara",
  "barletta andria trani": "Barletta-Andria-Trani", "verbano cusio ossola": "Verbano-Cusio-Ossola",
  "bolzano bozen": "Bolzano", "aosta aoste": "Aosta", "reggio nell emilia": "Reggio Emilia",
  "reggio di calabria": "Reggio Calabria",
}
for (const [alias, p] of Object.entries(ALIAS_PROV)) {
  const hit = PROV_INDEX.get(normGeo(p))
  if (hit) PROV_INDEX.set(alias, hit)
}
const ALIAS_REG: Record<string, string> = {
  "emilia romagna": "Emilia-Romagna", "friuli venezia giulia": "Friuli-Venezia Giulia",
  "trentino alto adige sudtirol": "Trentino-Alto Adige", "provincia autonoma di bolzano bozen": "Trentino-Alto Adige",
  "provincia autonoma di trento": "Trentino-Alto Adige", "valle d aosta vallee d aoste": "Valle d'Aosta",
}
for (const [alias, r] of Object.entries(ALIAS_REG)) REG_INDEX.set(alias, r)

/** Riconduce un valore di luogo grezzo a provincia e regione (null se non riconosciuto). */
export function resolveLuogo(raw: string | null | undefined): { provincia: string | null; regione: string | null } {
  if (!raw) return { provincia: null, regione: null }
  const n = normGeo(raw).replace(/^sezione regionale /, "")
  const prov = PROV_INDEX.get(n)
  if (prov) return prov
  const reg = REG_INDEX.get(n)
  if (reg) return { provincia: null, regione: reg }
  return { provincia: null, regione: null }
}
