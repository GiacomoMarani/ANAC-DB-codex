import type { Metadata } from "next"

// La pagina è "use client" e non può esportare metadata: li dichiara questo layout.
export const metadata: Metadata = {
  alternates: { canonical: "/ricerca-gare" },
  title: "Analisi AI dei bandi di gara — Tender AI DB",
  description:
    "Incolla il link di un bando di gara: l'AI ne estrae requisiti chiave, importi e scadenze per valutarlo in pochi istanti.",
}

export default function RicercaGareLayout({ children }: { children: React.ReactNode }) {
  return children
}
