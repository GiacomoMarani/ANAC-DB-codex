// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d
import { Suspense } from "react"
import type { Metadata } from "next"
import { CodiciCpvBrowser } from "./cpv-browser"
import { getDivisioni, getGareAperte, unaPerProcedura } from "@/lib/cpv-gare"

export const revalidate = 21600 // 6h, come il sync ANAC PVL

export const metadata: Metadata = {
  alternates: { canonical: "/codici-cpv" },
  title: "Codici CPV: le gare d'appalto per divisione — Tender AI DB",
  description:
    "Le 45 divisioni del CPV 2008 con le gare italiane aperte oggi per ciascuna, e la ricerca su tutti i 9.454 codici.",
}

export default async function CodiciCpvPage() {
  const [divisioni, tutte] = await Promise.all([getDivisioni(), getGareAperte()])
  // Una procedura con lotti in più divisioni è contata in ciascuna
  const divisioniGare = divisioni.map(d => ({
    ...d,
    aperte: unaPerProcedura(tutte.filter(g => g.divisione === d.code)).length,
  }))
  return (
    <Suspense>
      <CodiciCpvBrowser divisioniGare={divisioniGare} />
    </Suspense>
  )
}
