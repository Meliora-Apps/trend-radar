// Varianta locala, fara logare si fara Convex: `npm run local` (dupa `npm run local:build`).
// Serveste aceeasi interfata ca online, cu web/local-main.js in loc de web/main.js, plus:
//   /local-export/*  fisierele exportului din local-export/ (le face src/export/local-build.js)
//   /local-api/*     cererile live catre Apple (src/local/live.js), ca actiunile din convex/apple.js
//   /charts          pagina separata cu topurile App Store si Google Play (web/charts.html); datele ei: /charts-api (src/local/charts.js)
//   /search-api      cautarea unui app dupa nume, din bara de sus a ambelor pagini (src/local/search.js)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { liveActions } from './src/local/live.js';
import { chartsHandler } from './src/local/charts.js';
import { searchHandler } from './src/local/search.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const EXPORT = path.join(ROOT, 'local-export');

const page = () => fs.readFileSync(path.join(ROOT, 'src/local/public/index.html'), 'utf8')
  .replace(/<link rel="stylesheet" href="\/style.css">\s*/, '')
  .replace('<script type="module" src="/app.js"></script>', '<script type="module" src="/local-main.js"></script>');

function localServer() {
  return {
    name: 'trend-radar-local',
    configureServer(server) {
      // Pagina separata cu topurile: /charts (= web/charts.html) si datele ei, live de la Apple (src/local/charts.js).
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/charts' || req.url?.startsWith('/charts?')) req.url = `/charts.html${req.url.slice('/charts'.length)}`;
        next();
      });
      server.middlewares.use('/charts-api', chartsHandler);
      server.middlewares.use('/search-api', searchHandler);

      server.middlewares.use('/local-export', (req, res) => {
        const rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/+/, '');
        const file = path.resolve(EXPORT, rel);
        if (!file.startsWith(EXPORT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
          res.statusCode = 404;
          return res.end('lipseste');
        }
        // .gz se trimite ca atare (browserul il decomprima singur, in web/remote-api.js), fara Content-Encoding.
        res.setHeader('content-type', file.endsWith('.json') ? 'application/json' : 'application/gzip');
        res.setHeader('cache-control', 'no-store');
        fs.createReadStream(file).pipe(res);
      });

      server.middlewares.use('/local-api', async (req, res) => {
        const send = (status, body) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(body));
        };
        const name = new URL(req.url, 'http://localhost').pathname.replace(/^\/+apple\//, '');
        const action = Object.hasOwn(liveActions, name) ? liveActions[name] : null;
        if (req.method !== 'POST' || !action) return send(404, { error: 'necunoscut' });
        try {
          const chunks = [];
          for await (const c of req) chunks.push(c);
          const args = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          send(200, await action(args) ?? null);
        } catch (err) {
          send(500, { error: String(err.message ?? err) });
        }
      });
    },
  };
}

export default defineConfig({
  root: 'web',
  envDir: '..',
  server: { fs: { allow: ['..'] } },
  // Doar index.html devine pagina ASO; web/charts.html (topurile) ramane cum e scrisa.
  plugins: [{ name: 'shared-page', transformIndexHtml: { order: 'pre', handler: (html, ctx) => (ctx.path === '/index.html' ? page() : html) } }, localServer()],
});
