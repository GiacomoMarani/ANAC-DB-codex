import type { Metadata } from "next"

// La pagina è "use client" e non può esportare metadata: li dichiara questo layout.
export const metadata: Metadata = {
  alternates: { canonical: "/ricerca-gare" },
  title: "Analisi avanzata: le gare d'appalto adatte alla tua azienda — Tender AI DB",
  description:
    "Inserisci il sito web della tua azienda: l'AI ne ricava settore, parole chiave e codici CPV e trova le gare d'appalto pubbliche più pertinenti.",
}

export default function RicercaGareLayout({ children }: { children: React.ReactNode }) {
  return children
}
