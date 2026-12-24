// Intermediarul cautarii iTunes (folosit de Convex, vezi searchProxy in src/apple/clients.js): Apple blocheaza
// cautarea de pe adresele comune ale Convex (403), dar raspunde normal de pe Vercel. Trece mai departe doar
// cereri catre https://itunes.apple.com/search, doar cu parola (SEARCH_PROXY_SECRET), si intoarce raspunsul
// Apple asa cum e (cod + continut), ca 429/403 sa ajunga la ritmul din Convex.
import { timingSafeEqual } from 'node:crypto';

const same = (a, b) => {
  const x = Buffer.from(String(a ?? '')); const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

export default async function handler(req, res) {
  const secret = process.env.SEARCH_PROXY_SECRET;
  if (!secret || !same(req.headers['x-proxy-secret'], secret)) return res.status(401).json({ error: 'unauthorized' });
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  try {
    const r = await fetch(`https://itunes.apple.com/search${query}`, { signal: AbortSignal.timeout(25_000) });
    res.status(r.status).setHeader('content-type', r.headers.get('content-type') ?? 'application/json');
    res.setHeader('cache-control', 'no-store');
    return res.send(Buffer.from(await r.arrayBuffer()));
  } catch (err) {
    return res.status(502).json({ error: String(err?.message ?? err) });
  }
}
