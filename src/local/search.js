// Cautarea unui app dupa nume, in App Store, Google Play si Steam, pentru bara de sus a paginilor locale (web/topbar.js).
// GET /search-api?store=all|apple|google|steam&cc=us&q=instagram -> lista de aplicatii (cel mult 25 pe magazinele mobile, 10 pe
// Steam). Un app gasit in ambele magazine mobile (acelasi nume si acelasi editor) apare o singura data, cu ambele magazine in
// `apps`; jocurile Steam raman randuri separate (Steam nu da editorul, deci nu se poate verifica ca e acelasi app).
// App Store: iTunes Search (acelasi serviciu ca in colectare). Google Play: google-play-scraper (se incarca doar aici).
// Steam: store.steampowered.com/api/storesearch (public, fara cheie; da nume, pret, imagine, platforme, nota Metacritic).
import { STOREFRONTS } from './storefronts.js';
import { PLAY_COUNTRIES } from './play-meta.js';
import { BadRequest, STORES, appleApp, playApp, jsonEndpoint } from './charts.js';

const LIMIT = 25;
const TTL_MS = 5 * 60_000; // aceeasi cautare nu se cere a doua oara in 5 minute (Apple limiteaza cautarile pe adresa IP)
const MAX_CACHED = 200;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cache = new Map();
export const SEARCH_STORES = [...STORES, 'steam'];
const LABEL = { apple: 'App Store', google: 'Google Play', steam: 'Steam' };

async function appleSearch(term, cc) {
  const url = `https://itunes.apple.com/search?${new URLSearchParams({ term, country: cc, media: 'software', entity: 'software', limit: String(LIMIT), lang: 'en_us' })}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (res.ok) return ((await res.json()).results ?? []).filter((r) => r.trackId && r.trackName).slice(0, LIMIT).map((r) => appleApp(r, cc));
    if (res.status === 403 || res.status === 429) throw new Error('Apple is limiting searches from this computer right now, try again in a minute');
    if (attempt >= 1 || res.status < 500) throw new Error(`Apple search: HTTP ${res.status}`);
    await sleep(1500);
  }
}

async function playSearch(term, cc) {
  const { default: gplay } = await import('google-play-scraper');
  const list = await gplay.search({ term, num: LIMIT, country: cc, lang: 'en', fullDetail: false, requestOptions: { timeout: { request: 20_000 } } });
  return list.filter((a) => a.appId).slice(0, LIMIT).map((a) => playApp(a, cc));
}

// Steam da pretul in sutimi pentru orice moneda (si la JPY / KRW / CLP: 1480 yeni = 148000), deci mereu impartit la 100.
function steamPrice(cents, currency) {
  if (typeof cents !== 'number' || !/^[A-Z]{3}$/.test(currency ?? '')) return null;
  const amount = cents / 100;
  const whole = amount >= 1000 && Number.isInteger(amount); // monede fara subdiviziuni (IDR, VND, CLP...): fara ",00"
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, ...(whole ? { maximumFractionDigits: 0 } : {}) }).format(amount);
  } catch { return `${currency} ${amount}`; }
}

const STEAM_PLATFORMS = [['windows', 'Windows'], ['mac', 'macOS'], ['linux', 'Linux']];
const STEAM_PATH = { app: 'app', sub: 'sub', bundle: 'bundle' };

// Un rezultat Steam (storesearch): aceleasi campuri ca la App Store / Google Play. Steam nu da editorul, categoria sau
// notele utilizatorilor in aceasta cautare: in loc de categorie se arata platformele, iar nota e cea Metacritic (daca exista).
// Fara `price` = joc gratuit, demo, continut aditional fara pret propriu sau nelansat: nu se poate deosebi, deci nu se scrie nimic.
export function steamApp(r, cc) {
  const p = r.price;
  const final = steamPrice(p?.final, p?.currency);
  const initial = steamPrice(p?.initial, p?.currency);
  const platforms = STEAM_PLATFORMS.filter(([k]) => r.platforms?.[k]).map(([, label]) => label);
  const score = Number(r.metascore);
  return {
    id: r.id,
    name: r.name,
    icon: /^https:\/\//.test(r.tiny_image ?? '') ? r.tiny_image : '',
    seller: '',
    genreName: platforms.join(' · ') || null,
    rating: null,
    ratings: null,
    price: final,
    was: final && p.initial > p.final ? initial : null, // pretul fara reducere, doar cand e reducere
    metascore: score > 0 && score <= 100 ? score : null,
    url: `https://store.steampowered.com/${STEAM_PATH[r.type] ?? 'app'}/${encodeURIComponent(r.id)}/?cc=${cc}`,
  };
}

const STEAM_LIMIT = 10; // cat intoarce Steam
async function steamSearch(term, cc) {
  const url = `https://store.steampowered.com/api/storesearch/?${new URLSearchParams({ term, cc, l: 'en' })}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (res.ok) return ((await res.json()).items ?? []).filter((r) => r.id && r.name).slice(0, STEAM_LIMIT).map((r) => steamApp(r, cc));
    if (res.status === 403 || res.status === 429) throw new Error('Steam is limiting searches from this computer right now, try again in a minute');
    if (attempt >= 1 || res.status < 500) throw new Error(`Steam search: HTTP ${res.status}`);
    await sleep(1500);
  }
}

const SEARCHERS = { apple: appleSearch, google: playSearch, steam: steamSearch };

// O cautare intr-un singur magazin (cu cache): lista de randuri, in ordinea relevantei.
async function searchOne(store, cc, q) {
  const key = `${store}/${cc}/${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows;
  const rows = await SEARCHERS[store](q, cc);
  cache.set(key, { at: Date.now(), rows });
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value); // cel mai vechi
  return rows;
}

const norm = (s) => String(s ?? '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
// Acelasi app in ambele magazine: acelasi nume si editori care se potrivesc ("Instagram, Inc." ~ "Instagram").
export function sameApp(a, g) {
  const n = norm(a.name);
  if (!n || n !== norm(g.name)) return false;
  const sa = norm(a.seller);
  const sg = norm(g.seller);
  const [short, long] = sa.length <= sg.length ? [sa, sg] : [sg, sa];
  return short.length >= 3 && long.startsWith(short);
}

// `was` (pret fara reducere) si `metascore` exista doar la Steam: se adauga numai cand au valoare.
const info = (store, r) => ({ store, id: r.id, url: r.url, rating: r.rating, ratings: r.ratings, price: r.price, ...(r.was ? { was: r.was } : {}), ...(r.metascore ? { metascore: r.metascore } : {}) });
const entry = (store, r) => ({ name: r.name, seller: r.seller, icon: r.icon, genreName: r.genreName, apps: [info(store, r)] });

// Lista unica: fiecare app o data, in ordinea relevantei din cautari (locul 1 din fiecare magazin sta langa celelalte).
// Jocurile Steam nu se imbina cu aplicatiile mobile (nu au editor de comparat) si vin dupa ele la acelasi loc.
export function mergeResults(appleRows, googleRows, steamRows = []) {
  const taken = new Set();
  const out = [];
  appleRows.forEach((a, i) => {
    const j = googleRows.findIndex((g, k) => !taken.has(k) && sameApp(a, g));
    const e = entry('apple', a);
    if (j >= 0) { taken.add(j); e.apps.push(info('google', googleRows[j])); }
    out.push({ at: j >= 0 ? Math.min(i, j) : i, e });
  });
  googleRows.forEach((g, j) => { if (!taken.has(j)) out.push({ at: j, e: entry('google', g) }); });
  steamRows.forEach((s, k) => out.push({ at: k, e: entry('steam', s) }));
  return out.sort((x, y) => x.at - y.at || y.e.apps.length - x.e.apps.length).map((x) => x.e); // la egalitate: cele din ambele magazine, apoi App Store, Google Play, Steam (sortarea pastreaza ordinea de inserare)
}

// Tara trebuie sa fie una pe care o cunoaste magazinul ales; Steam accepta orice tara (alege singur moneda), deci ajunge sa fie cunoscuta de Apple sau Google.
const COUNTRIES = { apple: STOREFRONTS, google: PLAY_COUNTRIES, steam: [...new Set([...STOREFRONTS, ...PLAY_COUNTRIES])] };

export async function searchApps({ store = 'all', country, term }) {
  if (store !== 'all' && !SEARCH_STORES.includes(store)) throw new BadRequest(`Unknown store: ${store}`);
  const cc = String(country ?? '').toLowerCase();
  const wanted = store === 'all' ? SEARCH_STORES : [store];
  for (const s of wanted) if (!COUNTRIES[s].includes(cc)) throw new BadRequest(`Unknown country: ${country}`);
  const q = String(term ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (q.length < 2) throw new BadRequest('Type at least 2 characters');
  if (q.length > 80) throw new BadRequest('Search is too long (80 characters at most)');

  const settled = await Promise.allSettled(wanted.map((s) => searchOne(s, cc, q)));
  const rows = {};
  const errors = {};
  settled.forEach((r, i) => { if (r.status === 'fulfilled') rows[wanted[i]] = r.value; else errors[wanted[i]] = String(r.reason?.message ?? r.reason); });
  if (!Object.keys(rows).length) { // nimic de aratat: toate magazinele au esuat
    const all = wanted.map((s) => `${LABEL[s]}: ${errors[s]}`);
    throw new Error(wanted.length === 1 ? errors[wanted[0]] : all.join(' · '));
  }
  const results = store === 'all'
    ? mergeResults(rows.apple ?? [], rows.google ?? [], rows.steam ?? []) // un magazin cazut lipseste din lista, restul se imbina la fel
    : rows[store].map((r) => entry(store, r));
  return { store, country: cc, term: q, fetchedAt: Date.now(), results, errors };
}

export const searchHandler = jsonEndpoint((q) => searchApps({ store: q.get('store') || 'all', country: q.get('cc'), term: q.get('q') }));
