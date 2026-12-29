// Vincitori per elenco di CIG dal cruscotto open data ANAC (Superset, datasource 85).
const BASE = "https://dati.anticorruzione.it"
const UA = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" }
const PER_QUERY = 1000
const LIMITE = 50000
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function apriSessione() {
  const r = await fetch(`${BASE}/api/v1/security/csrf_token/`, { headers: UA })
  const t = await r.text()
  if (!t.startsWith("{")) throw new Error(`cruscotto ANAC non raggiungibile (HTTP ${r.status}, risposta non JSON)`)
  return { csrf: JSON.parse(t).result, cookie: r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ") }
}

/** Map cig → Map(codice fiscale → denominazione). */
export async function cercaVincitori(cigs) {
  const out = new Map()
  let s = null
  for (let i = 0; i < cigs.length; i += PER_QUERY) {
    const body = JSON.stringify({
      datasource: { id: 85, type: "table" }, force: false,
      queries: [{
        columns: ["cig", "cod_fisc_partecipante", "denominazione_partecipante"], metrics: [], row_limit: LIMITE,
        filters: [{ col: "cig", op: "IN", val: cigs.slice(i, i + PER_QUERY) }],
      }],
      form_data: { datasource: "85__table", viz_type: "table" }, result_format: "json", result_type: "full",
    })
    for (let t = 1; ; t++) {
      try {
        s ??= await apriSessione()
        const r = await fetch(`${BASE}/api/v1/chart/data`, {
          method: "POST", body, signal: AbortSignal.timeout(120000),
          headers: { ...UA, "Content-Type": "application/json", "X-CSRFToken": s.csrf, Referer: `${BASE}/superset/`, Cookie: s.cookie },
        })
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const { data } = (await r.json()).result[0]
        if (data.length >= LIMITE) throw new Error("risposta troncata: ridurre PER_QUERY")
        for (const x of data) {
          if (!x.cod_fisc_partecipante) continue
          if (!out.has(x.cig)) out.set(x.cig, new Map())
          out.get(x.cig).set(x.cod_fisc_partecipante, x.denominazione_partecipante)
        }
        break
      } catch (e) {
        if (t >= 5) throw new Error(`vincitori: ${e.message}`)
        s = null
        await sleep(3000 * t)
      }
    }
  }
  return out
}
