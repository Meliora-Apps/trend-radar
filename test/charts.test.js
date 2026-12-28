import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getChart, BadRequest, appleApp, playApp, jsonEndpoint } from '../src/local/charts.js';
import { searchApps, mergeResults, sameApp, steamApp } from '../src/local/search.js';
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

// ---------- Steam (src/local/search.js) ----------
test('search: Steam refuza tara necunoscuta si textul scurt (fara cereri de retea)', async () => {
  await sRejects({ store: 'steam', country: 'zz', term: 'portal' }, /Unknown country/);
  await sRejects({ store: 'steam', country: '../x', term: 'portal' }, /Unknown country/);
  await sRejects({ store: 'steam', country: 'us', term: 'p' }, /at least 2/);
});

test('steamApp: aceleasi campuri ca appleApp / playApp, pret in sutimi, reducere, Metacritic, platforme, doar linkuri Steam', () => {
  const item = { type: 'app', id: 413150, name: 'Stardew Valley', tiny_image: 'https://shared.akamai.steamstatic.com/x.jpg', metascore: '89', platforms: { windows: true, mac: true, linux: false }, price: { currency: 'USD', initial: 1499, final: 999 } };
  const s = steamApp(item, 'us');
  assert.deepEqual(Object.keys(s).filter((k) => !['was', 'metascore'].includes(k)).sort(), Object.keys(appleApp({ trackId: 1, trackName: 'x' }, 'us')).sort());
  assert.equal(s.price, '$9.99');
  assert.equal(s.was, '$14.99', 'pretul fara reducere, doar cand e reducere');
  assert.equal(s.metascore, 89);
  assert.equal(s.genreName, 'Windows · macOS');
  assert.equal(s.url, 'https://store.steampowered.com/app/413150/?cc=us');
  assert.equal(s.seller, '');

  const full = steamApp({ ...item, price: { currency: 'USD', initial: 1499, final: 1499 }, metascore: '' }, 'us');
  assert.equal(full.was, null, 'fara reducere');
  assert.equal(full.metascore, null, 'fara nota');

  const free = steamApp({ id: 570, name: 'Dota 2', tiny_image: 'http://insecure/x.jpg', platforms: {} }, 'us');
  assert.equal(free.price, null, 'fara pret: nu se scrie nimic (gratuit, demo sau nelansat nu se pot deosebi)');
  assert.equal(free.icon, '', 'doar https');
  assert.equal(free.genreName, null);
  assert.equal(steamApp({ ...item, type: 'bundle', id: 9 }, 'ro').url, 'https://store.steampowered.com/bundle/9/?cc=ro');
  assert.equal(steamApp({ ...item, type: 'weird' }, 'ro').url, 'https://store.steampowered.com/app/413150/?cc=ro', 'tip necunoscut = pagina de joc');
});

test('steamApp: Steam da pretul in sutimi si la monedele fara subdiviziuni (1480 yeni = 148000)', () => {
  const price = (currency, final) => steamApp({ id: 1, name: 'x', price: { currency, initial: final, final } }, 'us').price?.replace(/ /g, ' '); // Intl scrie un spatiu nedespartibil intre cod si suma
  assert.equal(price('JPY', 148000), '¥1,480');
  assert.equal(price('KRW', 1600000), '₩16,000');
  assert.equal(price('EUR', 1399), '€13.99');
  assert.equal(price('USD', 1000), '$10.00', 'monedele cu subdiviziuni isi pastreaza zecimalele');
  assert.equal(price('IDR', 12000000), 'IDR 120,000', 'fara ",00" la sume intregi mari');
  assert.equal(steamApp({ id: 1, name: 'x', price: { currency: 'zzz!', initial: 1, final: 1 } }, 'us').price, null, 'moneda nevalida');
});

test('search: jocurile Steam vin langa aplicatii la acelasi loc si nu se imbina cu ele', () => {
  const row = (id, name, seller, store) => ({ id, name, seller, icon: '', genreName: null, rating: 4, ratings: 1, price: 'Free', url: `https://x/${store}/${id}` });
  const steam = (id, name) => ({ ...steamApp({ id, name, metascore: '90', price: { currency: 'USD', initial: 2000, final: 1000 } }, 'us') });
  const out = mergeResults(
    [row(1, 'Terraria', 'Acme Games', 'apple'), row(2, 'Maps', 'Acme Games', 'apple')],
    [row('g0', 'Terraria', 'Acme Games', 'google')],
    [steam(105600, 'Terraria'), steam(7, 'Maps')],
  );
  assert.deepEqual(out.map((e) => `${e.name}:${e.apps.map((a) => a.store)}`), ['Terraria:apple,google', 'Terraria:steam', 'Maps:apple', 'Maps:steam']);
  const sInfo = out[1].apps[0];
  assert.equal(sInfo.metascore, 90);
  assert.equal(sInfo.was, '$20.00');
  assert.equal(sInfo.rating, null);
  assert.deepEqual(Object.keys(out[0].apps[0]).sort(), ['id', 'price', 'rating', 'ratings', 'store', 'url'], 'apps mobile nu primesc campurile Steam');
  assert.equal(mergeResults([row(1, 'A', 'Bb Cc', 'apple')], []).length, 1, 'fara lista Steam merge ca inainte');
});

test('search: cautare doar in Steam (cerere simulata): lista din storesearch, in ordinea Steam, cu eroare clara la 429', async () => {
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    if (String(url).includes('term=limited')) return { ok: false, status: 429 };
    return { ok: true, json: async () => ({ total: 2, items: [
      { type: 'app', id: 730, name: 'Counter-Strike 2', tiny_image: 'https://s/730.jpg', platforms: { windows: true, linux: true } },
      { type: 'app', id: 10, name: 'Counter-Strike', tiny_image: 'https://s/10.jpg', metascore: '88', platforms: { windows: true }, price: { currency: 'USD', initial: 999, final: 999 } },
    ] }) };
  };
  try {
    const r = await searchApps({ store: 'steam', country: 'RO', term: '  steam   test ' });
    assert.equal(r.country, 'ro');
    assert.equal(r.term, 'steam test');
    assert.deepEqual(r.results.map((e) => e.name), ['Counter-Strike 2', 'Counter-Strike']);
    assert.equal(r.results[1].apps[0].price, '$9.99');
    assert.equal(r.results[1].apps[0].store, 'steam');
    assert.equal(seen.length, 1);
    assert.match(seen[0], /^https:\/\/store\.steampowered\.com\/api\/storesearch\/\?term=steam\+test&cc=ro&l=en$/);
    await searchApps({ store: 'steam', country: 'ro', term: 'steam test' });
    assert.equal(seen.length, 1, 'a doua cautare identica vine din cache');
    await assert.rejects(() => searchApps({ store: 'steam', country: 'us', term: 'limited' }), /Steam is limiting searches/);
  } finally {
    globalThis.fetch = realFetch;
  }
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
