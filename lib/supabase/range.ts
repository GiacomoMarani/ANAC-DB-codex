/**
 * Pagina oltre l'ultima: PostgREST risponde PGRST103 (416) senza count, ma il totale è nel
 * messaggio: "An offset of 200 was requested, but there are only 40 rows."
 * Restituisce quel totale, oppure null se l'errore è un altro.
 */
export function totalFromRangeError(error: { code?: string; details?: string | null } | null): number | null {
  if (error?.code !== "PGRST103") return null
  return Number(error.details?.match(/only (\d+) rows/)?.[1] ?? 0)
}
