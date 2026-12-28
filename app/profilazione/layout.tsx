import type { Metadata } from "next"

// La pagina è "use client" e non può esportare metadata: li dichiara questo layout.
export const metadata: Metadata = {
  alternates: { canonical: "/profilazione" },
  title: "Profilazione aziendale per Partita IVA — Tender AI DB",
  description:
    "Inserisci una Partita IVA o il nome dell'azienda: codici CPV, storico appalti vinti, copertura territoriale e bandi pubblici compatibili in pochi secondi.",
}

export default function ProfilazioneLayout({ children }: { children: React.ReactNode }) {
  return children
}
