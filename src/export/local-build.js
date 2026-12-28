// Varianta locala (fara Convex, fara logare): din fisierele zilnice din data/ face baza SQLite (local.db) si
// exportul pe care il citeste site-ul (aceleasi fisiere ca online, src/export/build.js), in local-export/.
//   npm run local:build        (se poate repeta oricand: importa doar ce e nou in data/)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../local/sqlite-fix.js';
import { openDb, importAll } from '../local/db.js';
import { exportFiles } from './build.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = path.join(ROOT, 'data');
const OUT = path.join(ROOT, 'local-export');
const DB = path.join(ROOT, 'local.db');

if (!fs.existsSync(path.join(DATA, 'days'))) {
  console.error(`Nu gasesc ${DATA}/days: n-ai date de importat.`);
  process.exit(1);
}

let t = Date.now();
const db = openDb(DB);
console.log('Import din data/ in local.db (prima data dureaza cateva minute)...');
const imported = importAll(db, DATA);
console.log(`  importat: ${JSON.stringify(imported)} in ${Math.round((Date.now() - t) / 1000)} s`);

// Export nou intr-un director separat, apoi inlocuieste exportul vechi (site-ul nu vede niciodata un export pe jumatate).
const tmp = `${OUT}.tmp`;
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

let cloud = null;
try { cloud = JSON.parse(fs.readFileSync(path.join(DATA, 'status.json'), 'utf8')); } catch { /* fara status.json */ }

t = Date.now();
const keys = [];
for (const [key, buf] of exportFiles(db, { cloud, log: (m) => console.log(`  ${m}`) })) {
  const file = path.join(tmp, `${key}.gz`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  keys.push(key);
  if (keys.length % 100 === 0) console.log(`  ${keys.length} fisiere...`);
}
db.close();
fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify({ builtAt: new Date().toISOString(), keys }));
fs.rmSync(OUT, { recursive: true, force: true });
fs.renameSync(tmp, OUT);
console.log(`Gata: ${keys.length} fisiere in local-export/ (${Math.round((Date.now() - t) / 1000)} s). Porneste cu: npm run local`);
