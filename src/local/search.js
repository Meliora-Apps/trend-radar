// Cautarea unui app dupa nume, in App Store si Google Play, pentru bara de sus a paginilor locale (web/topbar.js).
// GET /search-api?store=all|apple|google&cc=us&q=instagram -> lista de aplicatii (cel mult 25 pe magazin). Un app gasit in
// ambele magazine (acelasi nume si acelasi editor) apare o singura data, cu ambele magazine in `apps`.
// App Store: iTunes Search (acelasi serviciu ca in colectare). Google Play: google-play-scraper (se incarca doar aici).
import { STOREFRONTS } from './storefronts.js';
import { PLAY_COUNTRIES } from './play-meta.js';
import { BadRequest, STORES, appleApp, playApp, jsonEndpoint } from './charts.js';

const LIMIT = 25;
const TTL_MS = 5 * 60_000; // aceeasi cautare nu se cere a doua oara in 5 minute (Apple limiteaza cautarile pe adresa IP)
const MAX_CACHED = 200;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cache = new Map();
const LABEL = { apple: 'App Store', google: 'Google Play' };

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

// O cautare intr-un singur magazin (cu cache): lista de randuri, in ordinea relevantei.
async function searchOne(store, cc, q) {
  const key = `${store}/${cc}/${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows;
  const rows = store === 'apple' ? await appleSearch(q, cc) : await playSearch(q, cc);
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

const info = (store, r) => ({ store, id: r.id, url: r.url, rating: r.rating, ratings: r.ratings, price: r.price });
const entry = (store, r) => ({ name: r.name, seller: r.seller, icon: r.icon, genreName: r.genreName, apps: [info(store, r)] });

// Lista unica: fiecare app o data, in ordinea relevantei din cele doua cautari (locul 1 din fiecare magazin sta langa celalalt).
export function mergeResults(appleRows, googleRows) {
  const taken = new Set();
  const out = [];
  appleRows.forEach((a, i) => {
    const j = googleRows.findIndex((g, k) => !taken.has(k) && sameApp(a, g));
    const e = entry('apple', a);
    if (j >= 0) { taken.add(j); e.apps.push(info('google', googleRows[j])); }
    out.push({ at: j >= 0 ? Math.min(i, j) : i, e });
  });
  googleRows.forEach((g, j) => { if (!taken.has(j)) out.push({ at: j, e: entry('google', g) }); });
  return out.sort((x, y) => x.at - y.at || y.e.apps.length - x.e.apps.length).map((x) => x.e); // la egalitate: cele din ambele magazine, apoi App Store
}

export async function searchApps({ store = 'all', country, term }) {
  if (store !== 'all' && !STORES.includes(store)) throw new BadRequest(`Unknown store: ${store}`);
  const cc = String(country ?? '').toLowerCase();
  const wanted = store === 'all' ? STORES : [store];
  for (const s of wanted) if (!(s === 'apple' ? STOREFRONTS : PLAY_COUNTRIES).includes(cc)) throw new BadRequest(`Unknown country: ${country}`);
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
  const results = store === 'all' && rows.apple && rows.google
    ? mergeResults(rows.apple, rows.google)
    : wanted.filter((s) => rows[s]).flatMap((s) => rows[s].map((r) => entry(s, r)));
  return { store, country: cc, term: q, fetchedAt: Date.now(), results, errors };
}

export const searchHandler = jsonEndpoint((q) => searchApps({ store: q.get('store') || 'all', country: q.get('cc'), term: q.get('q') }));
