// Carica in Supabase (tabella storico_vincite) l'indice riassuntivo dello storico ANAC:
// una riga per impresa × ente × gruppo CPV a 3 cifre, solo lotti da 500.000 € in su.
// Legge gli SQLite locali data/anac_YYYY.sqlite; la tabella viene svuotata e ricaricata.
// Uso: node scripts/load-storico-vincite.cjs
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { createClient } = require('@supabase/supabase-js');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const SOGLIA = 500000;
const BATCH = 5000;

const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split(/\r?\n/)
  .filter(l => l.includes('=') && !l.startsWith('#'))
  .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, '')]; }));
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

function aggrega() {
  const files = fs.readdirSync(DATA).filter(f => /^anac_\d{4}\.sqlite$/.test(f)).sort();
  const db = new Database(':memory:');
  db.exec('CREATE TABLE l (cf TEXT, sa TEXT, cpv3 TEXT, cig TEXT, imp REAL, d TEXT)');
  for (const f of files) {
    db.exec(`ATTACH '${path.join(DATA, f).replace(/'/g, "''")}' AS y`);
    db.exec(`INSERT INTO l SELECT cod_fisc, coalesce(stazione_appaltante, ''), coalesce(substr(cod_cpv, 1, 3), ''), cig,
               coalesce(importo_lotto, importo_aggiudicazione, 0), data_aggiudicazione
             FROM y.aggiudicatari WHERE coalesce(importo_lotto, importo_aggiudicazione, 0) >= ${SOGLIA}`);
    db.exec('DETACH y');
  }
  // Lotti distinti per CIG (lo stesso CIG può comparire in più anni dopo una riaggiudicazione)
  const rows = db.prepare(`SELECT cf AS cod_fisc, sa AS stazione_appaltante, cpv3, COUNT(DISTINCT cig) AS lotti,
      ROUND(SUM(imp), 2) AS importo_totale, MIN(d) AS prima_data, MAX(d) AS ultima_data
    FROM (SELECT cf, sa, cpv3, cig, MAX(imp) imp, MAX(d) d FROM l GROUP BY cf, sa, cpv3, cig)
    GROUP BY cf, sa, cpv3`).all();
  db.close();
  return { files, rows };
}

(async () => {
  const { files, rows } = aggrega();
  console.log(`${files.length} DB annuali → ${rows.length} righe (lotti ≥ ${SOGLIA.toLocaleString('it-IT')} €)`);

  const del = await sb.from('storico_vincite').delete().neq('cod_fisc', '');
  if (del.error) throw new Error('svuotamento: ' + del.error.message);

  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    for (let attempt = 1; ; attempt++) {
      const { error } = await sb.from('storico_vincite').insert(chunk);
      if (!error) break;
      if (attempt >= 4) throw new Error(`batch ${i}: ${error.message}`);
      await new Promise(r => setTimeout(r, 2000 * attempt));
    }
    process.stdout.write(`\r  caricate ${Math.min(i + BATCH, rows.length)}/${rows.length}`);
  }
  const { count } = await sb.from('storico_vincite').select('*', { count: 'exact', head: true });
  console.log(`\nstorico_vincite: ${count} righe`);
})().catch(e => { console.error(e); process.exit(1); });
