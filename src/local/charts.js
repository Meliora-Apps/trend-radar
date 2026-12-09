// Topurile App Store si Google Play pentru pagina separata web/charts.html (npm run local -> /charts.html).
// Nu are legatura cu datele ASO din data/. App Store: listele vin live de la Apple (RSS iTunes, ca la colectare), iar
// iconita, rating-ul si pretul dintr-un singur lookup. Google Play: lista vine din pachetul google-play-scraper (Google nu
// are API public pentru topuri); lista nu aduce categoria sau numarul de voturi, deci acestea lipsesc. Miscarea in top
// (↑2 / ↓1) se calculeaza fata de un instantaneu salvat local in chart-snapshots/ (cel mult unul pe ora, 14 zile; apare
// dupa primul instantaneu mai vechi de 12 ore).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeAppleClient } from '../apple/clients.js';
import { makeRetry } from '../apple/net.js';
import { GENRES, GAME_SUBGENRES, genreName } from '../apple/genres.js';
import { STOREFRONTS } from './storefronts.js';
import { PLAY_COUNTRIES, PLAY_CATEGORIES, playCategoryLabel } from './play-meta.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SNAP_DIR = path.join(ROOT, 'chart-snapshots');
export const KINDS = { free: 'topfreeapplications', paid: 'toppaidapplications', grossing: 'topgrossingapplications' };
const PLAY_KINDS = { free: 'TOP_FREE', paid: 'TOP_PAID', grossing: 'GROSSING' };
export const STORES = ['apple', 'google'];

const TTL_MS = 5 * 60_000; // acelasi top nu se cere a doua oara la Apple in 5 minute
const BASELINE_MIN_AGE_MS = 12 * 3600_000; // miscarea se compara cu un instantaneu mai vechi de 12 ore
const SNAP_EVERY_MS = 3600_000;
const SNAP_KEEP_MS = 14 * 86400_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class BadRequest extends Error {}

const cache = new Map();

// Un singur apel pentru toate cele (cel mult 100) app-uri: iconita, rating, editor, categorie, pret, link.
async function lookup(ids, cc) {
  if (!ids.length) return new Map();
  const url = `https://itunes.apple.com/lookup?id=${ids.join(',')}&country=${cc}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (res.ok) return new Map(((await res.json()).results ?? []).map((r) => [r.trackId, r]));
    if (attempt >= 1 || (res.status !== 429 && res.status < 500)) throw new Error(`Apple lookup: HTTP ${res.status}`);
    await sleep(2000);
  }
}

const readSnaps = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).snapshots ?? []; } catch { return []; } };
function writeSnaps(file, snapshots) {
  fs.mkdirSync(SNAP_DIR, { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ snapshots }));
  fs.renameSync(`${file}.tmp`, file);
}

// Un app dintr-un raspuns Apple (lookup sau cautare): aceleasi campuri pentru topuri si pentru cautare.
export function appleApp(r, cc) {
  const link = r.trackViewUrl;
  return {
    id: r.trackId,
    name: r.trackName,
    icon: r.artworkUrl100 ?? '',
    seller: r.sellerName ?? r.artistName ?? '',
    genreName: r.primaryGenreName ?? null,
    rating: r.averageUserRating ?? null,
    ratings: r.userRatingCount ?? 0,
    price: r.price ? (r.formattedPrice ?? String(r.price)) : 'Free',
    url: /^https:\/\/apps\.apple\.com\//.test(link ?? '') ? link : `https://apps.apple.com/${cc}/app/id${r.trackId}`,
  };
}

// App Store: lista Apple + un lookup. Intoarce randurile fara miscare (se adauga la final, la fel pentru ambele magazine).
async function appleRows(cc, kind, genreId) {
  const client = makeAppleClient({ retry: makeRetry({ retries: 1, baseDelayMs: 2000 }) });
  const list = genreId ? await client.chart(cc, KINDS[kind], genreId) : await client.newFeed(cc, KINDS[kind]);
  const entries = list.filter((a) => a.id).slice(0, 100);
  const meta = await lookup(entries.map((a) => a.id), cc);
  return entries.map((a) => {
    const r = meta.get(a.id);
    const app = r ? appleApp(r, cc) : null; // fara lookup: ramane ce spune lista (nume, gen)
    return {
      rank: a.rank,
      id: a.id,
      name: app?.name || a.name,
      icon: app?.icon ?? '',
      seller: app?.seller ?? '',
      genreName: app?.genreName ?? genreName(a.genreId),
      rating: app?.rating ?? null,
      ratings: app?.ratings ?? 0,
      price: app?.price ?? null,
      url: app?.url ?? `https://apps.apple.com/${cc}/app/id${a.id}`,
    };
  });
}

function playPrice(a) {
  if (a.free) return 'Free';
  if (typeof a.price !== 'number' || !(a.price > 0)) return null;
  try { return new Intl.NumberFormat('en', { style: 'currency', currency: a.currency }).format(a.price); } catch { return `${a.currency ?? ''} ${a.price}`.trim(); }
}

// Un app dintr-o lista sau cautare Google Play. Lista nu spune categoria fiecarui app (doar cea aleasa, daca e cazul)
// si nu are numarul de voturi.
export function playApp(a, cc, category = null) {
  return {
    id: a.appId,
    name: a.title,
    icon: /^https:\/\//.test(a.icon ?? '') ? a.icon : '',
    seller: a.developer ?? '',
    genreName: category ? playCategoryLabel(category) : null,
    rating: typeof a.score === 'number' ? a.score : null,
    ratings: null,
    price: playPrice(a),
    url: `https://play.google.com/store/apps/details?id=${encodeURIComponent(a.appId)}&hl=en&gl=${cc}`,
  };
}

// Google Play: pachetul se incarca doar aici, ca App Store sa mearga si daca el lipseste sau se strica.
async function playRows(cc, kind, category) {
  const { default: gplay } = await import('google-play-scraper');
  const list = await gplay.list({
    collection: gplay.collection[PLAY_KINDS[kind]],
    ...(category ? { category: gplay.category[category] } : {}),
    country: cc,
    lang: 'en',
    num: 100,
    fullDetail: false,
    requestOptions: { timeout: { request: 30_000 } },
  });
  return list.filter((a) => a.appId).slice(0, 100).map((a, i) => ({ rank: i + 1, ...playApp(a, cc, category) }));
}

export async function getChart({ store = 'apple', country, kind, genre, fresh = false }) {
  if (!STORES.includes(store)) throw new BadRequest(`Unknown store: ${store}`);
  const apple = store === 'apple';
  const cc = String(country ?? '').toLowerCase();
  if (!(apple ? STOREFRONTS : PLAY_COUNTRIES).includes(cc)) throw new BadRequest(`Unknown country: ${country}`);
  if (!KINDS[kind]) throw new BadRequest(`Unknown chart: ${kind}`);
  const none = genre == null || genre === '' || genre === 'all';
  let category = null; // App Store: id numeric de gen; Google Play: cheia categoriei (GAME_PUZZLE)
  if (!none && apple) {
    category = Number(genre);
    if (!(category in GENRES) && !(category in GAME_SUBGENRES)) throw new BadRequest(`Unknown category: ${genre}`);
  } else if (!none) {
    category = String(genre);
    if (!PLAY_CATEGORIES.includes(category)) throw new BadRequest(`Unknown category: ${genre}`);
  }

  const key = `${store}/${cc}/${kind}/${category ?? 'all'}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const base = apple ? await appleRows(cc, kind, category) : await playRows(cc, kind, category);

  // Miscarea fata de instantaneul de acum >= 12 ore (cel mai recent dintre ele).
  const now = Date.now();
  const file = path.join(SNAP_DIR, `${apple ? '' : 'play_'}${cc}_${kind}_${category ?? 'all'}.json`);
  const snaps = readSnaps(file);
  const baseline = snaps.filter((s) => now - s.at >= BASELINE_MIN_AGE_MS).at(-1) ?? null;
  const rows = base.map((r) => {
    const was = baseline ? baseline.ranks[r.id] ?? null : null;
    return { ...r, move: was == null ? null : was - r.rank, isNew: !!baseline && was == null }; // move pozitiv = a urcat
  });

  if (!snaps.length || now - snaps.at(-1).at >= SNAP_EVERY_MS) {
    snaps.push({ at: now, ranks: Object.fromEntries(base.map((r) => [r.id, r.rank])) });
    writeSnaps(file, snaps.filter((s) => now - s.at < SNAP_KEEP_MS));
  }

  const value = { store, country: cc, kind, genre: category, fetchedAt: now, baselineAt: baseline?.at ?? null, rows };
  cache.set(key, { at: now, value });
  return value;
}

// Middleware JSON pentru serverul de dezvoltare: GET -> run(parametrii) -> 200; BadRequest -> 400; altfel 502.
export function jsonEndpoint(run) {
  return async (req, res) => {
    const send = (status, body) => {
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.setHeader('cache-control', 'no-store');
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'GET') return send(405, { error: 'GET only' });
    try {
      send(200, await run(new URL(req.url, 'http://localhost').searchParams));
    } catch (err) {
      send(err instanceof BadRequest ? 400 : 502, { error: String(err.message ?? err) });
    }
  };
}

// GET /charts-api?store=apple|google&cc=us&kind=free&genre=6014[&fresh=1]
export const chartsHandler = jsonEndpoint((q) => getChart({ store: q.get('store') || 'apple', country: q.get('cc'), kind: q.get('kind'), genre: q.get('genre'), fresh: q.get('fresh') === '1' }));
