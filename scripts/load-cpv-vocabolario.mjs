// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2024-2026 Giacomo Marani <ing.giacomo.marani@gmail.com>
// Project: ANAC-DB-codex — https://github.com/GiacomoMarani/ANAC-DB-codex
// Watermark: GM-ANAC-7f3a9c2e-4b1d-4e8f-a5c3-2d9f0e1b6a4d

/**
 * Carica il vocabolario CPV 2008 (public/cpv/cpv-full.json, 9.454 codici) nella tabella
 * public.cpv_vocabolario. Idempotente (upsert su code).
 *
 *   node --env-file=.env.local scripts/load-cpv-vocabolario.mjs
 *
 * label_norm non si invia: è una colonna generata dal database con public.norm_txt(),
 * la stessa funzione usata dal trigger su cig.
 */

import { readFileSync } from "fs"
import { createClient } from "@supabase/supabase-js"

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error("Mancano NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY")
  process.exit(1)
}
const supabase = createClient(url, key, { auth: { persistSession: false } })

const { items } = JSON.parse(readFileSync(new URL("../public/cpv/cpv-full.json", import.meta.url), "utf8"))
// item: [code "45453000-7", labelIt, level, parentCode, division, isLeaf, search]
const rows = items.map(([code, label, level, parent, division]) => ({
  code: code.slice(0, 8),
  check_digit: code.split("-")[1] ?? null,
  label_it: label,
  livello: level,
  parent_code: parent ? parent.slice(0, 8) : null,
  divisione: division,
}))

for (let i = 0; i < rows.length; i += 1000) {
  const { error } = await supabase.from("cpv_vocabolario").upsert(rows.slice(i, i + 1000), { onConflict: "code" })
  if (error) {
    console.error("Errore upsert:", error.message)
    process.exit(1)
  }
}
const { count } = await supabase.from("cpv_vocabolario").select("code", { count: "exact", head: true })
console.log(`cpv_vocabolario: ${count} codici (attesi ${rows.length})`)
if (count !== rows.length) process.exit(1)
