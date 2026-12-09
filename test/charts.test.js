import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getChart, BadRequest, appleApp, playApp, jsonEndpoint } from '../src/local/charts.js';
import { searchApps, mergeResults, sameApp } from '../src/local/search.js';
import { STOREFRONTS } from '../src/local/storefronts.js';
import { PLAY_COUNTRIES, PLAY_CATEGORIES, playCategoryLabel } from '../src/local/play-meta.js';

// Toate cererile de mai jos sunt respinse inainte sa porneasca vreo cerere de retea.
const rejects = (args, re) => assert.rejects(() => getChart(args), (e) => e instanceof BadRequest && re.test(e.message));

test('charts: refuza magazin, tara, tip sau categorie necunoscute', async () => {
  await rejects({ store: 'huawei', country: 'us', kind: 'free' }, /Unknown store/);
  await rejects({ store: 'apple', country: 'zz', kind: 'free' }, /Unknown country/);
  await rejects({ store: 'google', country: '../../etc', kind: 'free' }, /Unknown country/);
  await rejects({ store: 'apple', country: 'us', kind: 'bogus' }, /Unknown chart/);
  await rejects({ store: 'google', country: 'us', kind: 'bogus' }, /Unknown chart/);
});

test('charts: categoria se valideaza dupa magazin (id numeric la Apple, cheie la Google)', async () => {
  await rejects({ store: 'apple', country: 'us', kind: 'free', genre: '9999' }, /Unknown category/);
  await rejects({ store: 'apple', country: 'us', kind: 'free', genre: 'GAME' }, /Unknown category/);
  await rejects({ store: 'google', country: 'us', kind: 'free', genre: '6014' }, /Unknown category/);
  await rejects({ store: 'google', country: 'us', kind: 'free', genre: 'NOT_A_CATEGORY' }, /Unknown category/);
});

test('play-meta: liste fara dubluri, in litere mici / mari, fara caractere ciudate', () => {
  assert.ok(PLAY_COUNTRIES.includes('us') && PLAY_COUNTRIES.includes('md') && PLAY_COUNTRIES.includes('ro'));
  assert.equal(new Set(PLAY_COUNTRIES).size, PLAY_COUNTRIES.length);
  assert.ok(PLAY_COUNTRIES.every((cc) => /^[a-z]{2}$/.test(cc)));
  assert.ok(STOREFRONTS.every((cc) => /^[a-z]{2}$/.test(cc)));
  assert.equal(new Set(PLAY_CATEGORIES).size, PLAY_CATEGORIES.length);
  assert.ok(PLAY_CATEGORIES.every((k) => /^[A-Z_]+$/.test(k)));
  assert.ok(PLAY_CATEGORIES.includes('GAME') && PLAY_CATEGORIES.includes('GAME_PUZZLE'));
});

test('play-meta: etichetele categoriilor', () => {
  assert.equal(playCategoryLabel('GAME'), 'Games');
  assert.equal(playCategoryLabel('GAME_PUZZLE'), 'Puzzle');
  assert.equal(playCategoryLabel('GAME_ROLE_PLAYING'), 'Role Playing');
  assert.equal(playCategoryLabel('BOOKS_AND_REFERENCE'), 'Books & Reference');
  assert.equal(playCategoryLabel('HEALTH_AND_FITNESS'), 'Health & Fitness');
  assert.equal(playCategoryLabel('TOOLS'), 'Tools');
});

// ---------- cautarea (src/local/search.js) ----------
const sRejects = (args, re) => assert.rejects(() => searchApps(args), (e) => e instanceof BadRequest && re.test(e.message));

test('search: refuza text prea scurt sau lung, magazin si tara necunoscute (fara cereri de retea)', async () => {
  await sRejects({ country: 'us', term: 'a' }, /at least 2/);
  await sRejects({ country: 'us', term: '   ' }, /at least 2/);
  await sRejects({ country: 'us', term: 'x'.repeat(81) }, /too long/);
  await sRejects({ store: 'huawei', country: 'us', term: 'maps' }, /Unknown store/);
  await sRejects({ store: 'all', country: 'zz', term: 'maps' }, /Unknown country/);
  await sRejects({ store: 'google', country: '../x', term: 'maps' }, /Unknown country/);
});

test('search: acelasi app in ambele magazine = nume egal si editori potriviti', () => {
  const a = (name, seller) => ({ name, seller });
  assert.ok(sameApp(a('Instagram', 'Instagram, Inc.'), a('Instagram', 'Instagram')));
  assert.ok(sameApp(a('Bolt: Request a Ride', 'BOLT TECHNOLOGY OU'), a('Bolt: Request a Ride', 'Bolt Technology')));
  assert.ok(sameApp(a('Cafe Ünïcode!', 'Acme Ltd'), a('cafe ünïcode', 'ACME LTD.')));
  assert.ok(!sameApp(a('Instagram', 'Instagram, Inc.'), a('Instagram', 'Other Dev')), 'alt editor');
  assert.ok(!sameApp(a('Bolt', 'Bolt Technology'), a('Bolt Food', 'Bolt Technology')), 'alt nume');
  assert.ok(!sameApp(a('', 'X Corp'), a('', 'X Corp')), 'fara nume');
  assert.ok(!sameApp(a('Tool', 'AB'), a('Tool', 'AB')), 'editor prea scurt ca sa fie sigur');
});

test('search: lista unica imbina duplicatele si pastreaza ordinea relevantei din ambele magazine', () => {
  const row = (id, name, seller, store) => ({ id, name, seller, icon: '', genreName: store === 'apple' ? 'Travel' : null, rating: 4.5, ratings: 10, price: 'Free', url: `https://x/${store}/${id}` });
  const apple = [row(1, 'Bolt', 'Bolt Technology OU', 'apple'), row(2, 'Uber', 'Uber Technologies, Inc.', 'apple'), row(3, 'Lyft', 'Lyft, Inc.', 'apple')];
  const google = [row('g0', 'FreeNow', 'Intelligent Apps', 'google'), row('g1', 'Uber', 'Uber Technologies, Inc.', 'google'), row('g2', 'Bolt', 'Bolt Technology', 'google')];
  const out = mergeResults(apple, google);
  assert.equal(out.length, 4, 'Bolt si Uber apar o singura data');
  const byName = Object.fromEntries(out.map((e) => [e.name, e.apps.map((x) => x.store)]));
  assert.deepEqual(byName.Bolt, ['apple', 'google']);
  assert.deepEqual(byName.Uber, ['apple', 'google']);
  assert.deepEqual(byName.Lyft, ['apple']);
  assert.deepEqual(byName.FreeNow, ['google']);
  // Bolt (locul 0 in Apple) si FreeNow (locul 0 in Google) sunt primele; apoi Uber (1/1) si la urma Lyft (2)
  assert.deepEqual(out.map((e) => e.name), ['Bolt', 'FreeNow', 'Uber', 'Lyft']);
  assert.equal(out[0].genreName, 'Travel', 'campurile vin din App Store cand exista');
  assert.deepEqual(Object.keys(out[0].apps[0]).sort(), ['id', 'price', 'rating', 'ratings', 'store', 'url']);
});

test('search: un nume nu se imbina de doua ori cu acelasi rand din Google Play', () => {
  const row = (id, store) => ({ id, name: 'Maps', seller: 'Acme Corp', icon: '', genreName: null, rating: 4, ratings: 1, price: 'Free', url: `https://x/${store}/${id}` });
  const out = mergeResults([row(1, 'apple'), row(2, 'apple')], [row('g', 'google')]);
  assert.deepEqual(out.map((e) => e.apps.length), [2, 1], 'al doilea Maps din Apple ramane singur');
});

test('charts: appleApp si playApp dau aceleasi campuri, cu linkuri doar spre magazinul real', () => {
  const a = appleApp({ trackId: 7, trackName: 'N', artworkUrl100: 'https://i/x.png', sellerName: 'S', primaryGenreName: 'Travel', averageUserRating: 4.2, userRatingCount: 9, price: 0, trackViewUrl: 'https://evil.example/x' }, 'ro');
  assert.equal(a.url, 'https://apps.apple.com/ro/app/id7', 'linkul strain e inlocuit');
  assert.equal(a.price, 'Free');
  const g = playApp({ appId: 'a.b c', title: 'T', icon: 'http://insecure/x.png', developer: 'D', free: false, price: 3.5, currency: 'USD', score: 4.1 }, 'md', 'GAME_PUZZLE');
  assert.equal(g.url, 'https://play.google.com/store/apps/details?id=a.b%20c&hl=en&gl=md');
  assert.equal(g.icon, '', 'doar https');
  assert.equal(g.price, '$3.50');
  assert.equal(g.genreName, 'Puzzle');
  assert.deepEqual(Object.keys(a).sort(), Object.keys(g).sort());
});

test('jsonEndpoint: 405 la POST, 400 la BadRequest, 502 la alta eroare, 200 la succes', async () => {
  const call = async (run, method = 'GET') => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = JSON.parse(b); } };
    await jsonEndpoint(run)({ method, url: '/x?q=1' }, res);
    return res;
  };
  assert.equal((await call(() => ({}), 'POST')).statusCode, 405);
  assert.equal((await call(() => { throw new BadRequest('nope'); })).statusCode, 400);
  const bad = await call(() => { throw new Error('boom'); });
  assert.equal(bad.statusCode, 502);
  assert.equal(bad.body.error, 'boom');
  const ok = await call((q) => ({ q: q.get('q') }));
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(ok.body, { q: '1' });
  assert.equal(ok.headers['cache-control'], 'no-store');
});
