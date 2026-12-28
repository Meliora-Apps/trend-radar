// Varianta locala (npm run local): aceeasi interfata ca online (web/main.js), dar FARA logare si fara Convex.
// Fisierele exportului vin din local-export/ (npm run local:build), iar cererile live catre Apple trec prin
// serverul de dezvoltare (vite.local.config.js -> src/local/live.js).
import '../src/local/public/style.css';
import './web.css';
import './local.css';
import { mountTopbar } from './topbar.js';
import { makeRemoteApi } from './remote-api.js';

mountTopbar('aso'); // bara de sus cu comutatorul ASO Radar | Top Charts, la fel ca pe pagina topurilor

const notice = (html) => { document.querySelector('#notice').innerHTML = html; };

async function post(path, args) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args ?? {}) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  return body;
}

// "Verifica acum": ultima verificare a unui app o tinem in browser (online e in Convex).
const checkKey = (a) => `tr_check_${a.appId}_${a.country}`;
const readJson = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

async function start() {
  const manifest = await fetch('/local-export/manifest.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!manifest) {
    notice('<div class="notice bad">Nu există încă datele locale. Rulează <code>npm run local:build</code> în folderul proiectului, apoi reîncarcă pagina.</div>');
    return;
  }
  const have = new Set(manifest.keys);

  const convex = {
    query: async (name, args) => {
      if (name === 'data:urls') return { gen: manifest.builtAt, urls: args.keys.map((k) => (have.has(k) ? `/local-export/${k}.gz` : null)) };
      if (name === 'appChecks:last') return readJson(checkKey(args));
      throw new Error(`Necunoscut local: ${name}`);
    },
    action: (name, args) => post(`/local-api/${name.replace(':', '/')}`, args),
    mutation: async (name, args) => {
      if (name !== 'appChecks:save') throw new Error(`Necunoscut local: ${name}`);
      localStorage.setItem(checkKey(args), JSON.stringify({ appId: args.appId, country: args.country, at: Date.now(), results: args.results.slice(0, 200) }));
    },
  };

  const remote = makeRemoteApi(convex);
  globalThis.TR_API = remote.api;
  globalThis.TR_CSV = (href) => remote.csv(href).catch((err) => alert(err.message));
  const foot = document.querySelector('.side-foot');
  foot.querySelector('#refresh').textContent = 'Reîncarcă datele';
  foot.insertAdjacentHTML('beforeend', `<p class="muted small who">Local, fără logare · date din ${manifest.builtAt.slice(0, 16).replace('T', ' ')} UTC</p>`);
  await import('../src/local/public/app.js');
}

start().catch((err) => notice(`<div class="notice bad">Eroare: ${String(err.message ?? err)}</div>`));
