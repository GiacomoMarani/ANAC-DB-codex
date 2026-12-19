/**
 * Dati strutturati schema.org (JSON-LD) per motori di ricerca e LLM.
 * I testi arrivano da fonti esterne (oggetti di gara PVL/TED): "<" va escapato,
 * altrimenti un "</script>" nel testo chiuderebbe il tag.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  )
}

export const SITE_URL = "https://tender-ai-db.vercel.app"

/** BreadcrumbList: [nome, percorso] dalla radice alla pagina corrente. */
export function breadcrumb(items: [string, string][]): Record<string, unknown> {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, path], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: SITE_URL + path,
    })),
  }
}
