import type { MetadataRoute } from "next"
import { getDivisioni, getGareAperte } from "@/lib/cpv-gare"

const BASE = "https://tender-ai-db.vercel.app"

export const revalidate = 21600 // 6h, come il sync ANAC PVL

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // "/" non c'è: reindirizza a /gare
  const statiche = ["/gare", "/ricerca-gare", "/profilazione", "/codici-cpv"].map(p => ({ url: BASE + p }))
  const divisioni = (await getDivisioni()).map(d => ({ url: `${BASE}/codici-cpv/${d.code}` }))
  // Solo le gare aperte: le scadute restano raggiungibili ma non vanno promosse
  const gare = (await getGareAperte()).map(g => ({
    url: `${BASE}/gara/${g.cig}`,
    lastModified: g.dataPubblicazione ?? undefined,
  }))
  return [...statiche, ...divisioni, ...gare]
}
