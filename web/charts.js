// Pagina „Top Charts” (web/charts.html): topurile App Store și Google Play pe țară și categorie, live.
// Datele vin de la /charts-api (src/local/charts.js); magazinul, țara, tipul și categoria rămân în adresa paginii
// (?store=google&cc=us&kind=free&genre=GAME_PUZZLE; la App Store genre e id-ul numeric, ex. 6014).
import './charts.css';
import { mountTopbar } from './topbar.js';
import { esc, fmtCount, flag, countriesOf } from './util.js';
import { STOREFRONTS } from '../src/local/storefronts.js';
import { GENRES, GAME_SUBGENRES } from '../src/apple/genres.js';
import { PLAY_COUNTRIES, PLAY_CATEGORIES, playCategoryLabel } from '../src/local/play-meta.js';

mountTopbar('charts');

const $ = (s) => document.querySelector(s);
const KINDS = [['free', 'Top Free'], ['paid', 'Top Paid'], ['grossing', 'Top Grossing']];
const byName = (a, b) => a[1].localeCompare(b[1]);

// Ce diferă între magazine: țările, categoriile și textul sursei. Categoria e id numeric (App Store) sau cheie (Google Play).
const STORES = {
  apple: {
    label: 'App Store',
    source: 'Apple App Store charts (top 100)',
    codes: STOREFRONTS,
    countries: countriesOf(STOREFRONTS),
    genre: (v) => { const n = Number(v); return v != null && v !== '' && (n in GENRES || n in GAME_SUBGENRES) ? n : null; },
    genreOptions: () => `${Object.entries(GENRES).sort(byName).map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('')}
      <optgroup label="Games">${Object.entries(GAME_SUBGENRES).sort(byName).map(([id, n]) => `<option value="${id}">Games · ${esc(n)}</option>`).join('')}</optgroup>`,
    note: '',
  },
  google: {
    label: 'Google Play',
    source: 'Google Play top charts (top 100)',
    codes: PLAY_COUNTRIES,
    countries: countriesOf(PLAY_COUNTRIES),
    genre: (v) => (PLAY_CATEGORIES.includes(v) ? v : null),
    genreOptions: () => {
      const label = (k) => [k, playCategoryLabel(k)];
      const apps = PLAY_CATEGORIES.filter((k) => !k.startsWith('GAME_')).map(label).sort(byName);
      const games = PLAY_CATEGORIES.filter((k) => k.startsWith('GAME_')).map(label).sort(byName);
      return `${apps.map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}
        <optgroup label="Games">${games.map(([k, n]) => `<option value="${k}">Games · ${esc(n)}</option>`).join('')}</optgroup>`;
    },
    note: " Google doesn't list each app's category or rating count here, so those are blank unless you pick a category.",
  },
};

// ---------- stare: adresa paginii > ultima alegere > implicit ----------
const params = new URLSearchParams(location.search);
const saved = (() => { try { return JSON.parse(localStorage.getItem('tr_charts')) ?? {}; } catch { return {}; } })();
const pick = (v, ok, dflt) => (ok.includes(v) ? v : dflt);
// Un link vechi (?cc=us&kind=free) fără magazin înseamnă App Store, nu ultima alegere.
const store0 = pick(params.get('store') ?? (params.has('cc') ? 'apple' : saved.store), Object.keys(STORES), 'apple');
const state = {
  store: store0,
  cc: pick(params.get('cc') ?? saved.cc, STORES[store0].codes, 'us'),
  kind: pick(params.get('kind') ?? saved.kind, KINDS.map(([k]) => k), 'free'),
  genre: STORES[store0].genre(params.get('genre') ?? (params.has('store') || params.has('cc') ? null : saved.genre)),
};
function syncUrl() {
  const q = new URLSearchParams({ store: state.store, cc: state.cc, kind: state.kind, ...(state.genre ? { genre: state.genre } : {}) });
  history.replaceState(null, '', `?${q}`);
  try { localStorage.setItem('tr_charts', JSON.stringify(state)); } catch { /* fara stocare */ }
}

// ---------- bara de filtre ----------
$('#toolbar').innerHTML = `
  <div class="seg" role="group" aria-label="Store">${Object.entries(STORES).map(([k, st]) => `<button type="button" data-store="${k}">${st.label}</button>`).join('')}</div>
  <select class="sel" id="cc" aria-label="Country"></select>
  <div class="seg" role="group" aria-label="Chart">${KINDS.map(([k, l]) => `<button type="button" data-kind="${k}">${l}</button>`).join('')}</div>
  <select class="sel" id="genre" aria-label="Category"></select>
  <button type="button" class="refresh" id="refresh">Refresh</button>`;

// Țările și categoriile diferă de la un magazin la altul: listele se refac când se schimbă magazinul.
let listedStore = null;
function syncControls() {
  const st = STORES[state.store];
  if (listedStore !== state.store) {
    $('#cc').innerHTML = st.countries.map((c) => `<option value="${c.cc}">${flag(c.cc)}  ${esc(c.name)}</option>`).join('');
    $('#genre').innerHTML = `<option value="">All Categories</option>${st.genreOptions()}`;
    listedStore = state.store;
  }
  $('#cc').value = state.cc;
  $('#genre').value = state.genre ?? '';
  document.querySelectorAll('[data-store]').forEach((b) => b.classList.toggle('on', b.dataset.store === state.store));
  document.querySelectorAll('[data-kind]').forEach((b) => b.classList.toggle('on', b.dataset.kind === state.kind));
}
document.querySelectorAll('[data-store]').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.store === state.store) return;
  state.store = b.dataset.store;
  if (!STORES[state.store].codes.includes(state.cc)) state.cc = 'us';
  state.genre = null; // categoriile nu se potrivesc între magazine
  load();
}));
$('#cc').addEventListener('change', (e) => { state.cc = e.target.value; load(); });
$('#genre').addEventListener('change', (e) => { state.genre = STORES[state.store].genre(e.target.value); load(); });
document.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { state.kind = b.dataset.kind; load(); }));
$('#refresh').addEventListener('click', () => load(true));

// ---------- randare ----------
const skeleton = () => `<div class="card"><table><tbody>${Array.from({ length: 10 }, () => '<tr class="sk"><td><i></i></td><td><i></i></td><td><i></i></td><td><i></i></td><td><i></i></td></tr>').join('')}</tbody></table></div>`;

function move(r, hasBaseline) {
  if (!hasBaseline) return '';
  if (r.isNew) return '<span class="new">NEW</span>';
  if (r.move > 0) return `<span class="mv up" title="Up ${r.move} since the last snapshot">↑${r.move}</span>`;
  if (r.move < 0) return `<span class="mv down" title="Down ${-r.move} since the last snapshot">↓${-r.move}</span>`;
  return '<span class="mv flat">–</span>';
}

function row(r, hasBaseline) {
  const icon = /^https:\/\//.test(r.icon) ? `<img class="ico" src="${esc(r.icon)}" alt="" loading="lazy" width="46" height="46">` : '<span class="ico"></span>';
  const rating = r.rating ? `<span class="stars">★</span> ${r.rating.toFixed(1)}${r.ratings ? ` <span class="muted">(${fmtCount(r.ratings)})</span>` : ''}` : '<span class="muted">—</span>';
  const price = r.price == null ? '<span class="muted">—</span>' : `<span class="price${r.price === 'Free' ? '' : ' paid'}">${esc(r.price)}</span>`;
  return `<tr>
    <td class="rank"><span class="rk">#${r.rank}</span>${move(r, hasBaseline)}</td>
    <td><a class="app" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${icon}<span><b>${esc(r.name)}</b><small>${esc(r.seller)}</small></span></a></td>
    <td class="cat">${r.genreName ? esc(r.genreName) : '<span class="muted">—</span>'}</td>
    <td class="r">${rating}</td>
    <td class="r">${price}</td>
  </tr>`;
}

const ago = (ms) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
let shown = null; // { fetchedAt, baselineAt, store } al topului afisat, pentru „Updated … ago”
function drawTimes() {
  if (!shown) { $('#updated').textContent = ''; $('#foot').textContent = ''; return; }
  $('#updated').textContent = `Updated ${ago(shown.fetchedAt)}`;
  const st = STORES[shown.store];
  $('#foot').textContent = `Source: ${st.source}. ${shown.baselineAt
    ? `Rank changes compare with the snapshot from ${ago(shown.baselineAt)}.`
    : 'Rank changes (↑/↓) appear once a snapshot older than 12 hours exists; one is saved automatically each time you open a chart.'}${st.note}`;
}
setInterval(drawTimes, 30_000);

let token = 0; // un răspuns întârziat (altă țară aleasă între timp) nu suprascrie ecranul
let lastContext = '';
async function load(fresh = false) {
  const me = ++token;
  syncUrl();
  syncControls();
  const context = `${state.store}/${state.cc}`;
  if (context !== lastContext) { // căutarea din bara de sus urmează magazinul și țara topului
    lastContext = context;
    window.dispatchEvent(new CustomEvent('tr:context', { detail: { store: state.store, cc: state.cc } }));
  }
  $('#refresh').disabled = true;
  $('#out').innerHTML = skeleton();
  try {
    const res = await fetch(`/charts-api?${new URLSearchParams({ store: state.store, cc: state.cc, kind: state.kind, genre: state.genre ?? '', fresh: fresh ? '1' : '' })}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
    if (me !== token) return;
    const hasBaseline = data.baselineAt != null;
    $('#out').innerHTML = data.rows.length
      ? `<div class="card"><table><thead><tr><th>Rank</th><th>App</th><th>Category</th><th class="r">Rating</th><th class="r">Price</th></tr></thead><tbody>${data.rows.map((r) => row(r, hasBaseline)).join('')}</tbody></table></div>`
      : `<div class="card"><div class="msg">${STORES[data.store].label} returned no chart for this selection.</div></div>`;
    shown = { fetchedAt: data.fetchedAt, baselineAt: data.baselineAt, store: data.store };
  } catch (err) {
    if (me !== token) return;
    shown = null;
    $('#out').innerHTML = `<div class="card"><div class="msg bad">Couldn't load this chart: ${esc(err.message)}<br><button type="button" id="retry">Try again</button></div></div>`;
    $('#retry').addEventListener('click', () => load(true));
  } finally {
    if (me === token) { $('#refresh').disabled = false; drawTimes(); }
  }
}

load();
