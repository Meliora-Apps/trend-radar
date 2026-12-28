// Bara de sus comună, cu comutatorul „ASO Radar | Top Charts” și căutarea unui app după nume, pusă la fel pe ambele
// pagini (doar varianta locală): web/local-main.js (ASO) o montează cu 'aso', web/charts.js (topurile) cu 'charts'.
// Căutarea întreabă /search-api (src/local/search.js): o singură listă din App Store, Google Play și Steam (jocuri), pe țara
// aleasă în panou, fiecare rând cu iconița magazinului (sau a ambelor, dacă appul mobil e în amândouă). Pe pagina topurilor,
// țara din panou urmează țara topului afișat (evenimentul `tr:context`), dar o poți schimba și aici.
import './topbar.css';
import { STOREFRONTS } from '../src/local/storefronts.js';
import { PLAY_COUNTRIES } from '../src/local/play-meta.js';
import { esc, fmtCount, flag, countryName, countryOptions } from './util.js';

const LINKS = [['aso', 'ASO Radar', '/'], ['charts', 'Top Charts', '/charts']];
const COUNTRY_CODES = STOREFRONTS.filter((cc) => PLAY_COUNTRIES.includes(cc)); // țările în care merg ambele magazine
const FILTERS = [['all', 'All'], ['apple', 'App Store'], ['google', 'Google Play'], ['steam', 'Steam']];
const STORE = {
  apple: { label: 'App Store', link: /^https:\/\/apps\.apple\.com\// },
  google: { label: 'Google Play', link: /^https:\/\/play\.google\.com\// },
  steam: { label: 'Steam', link: /^https:\/\/store\.steampowered\.com\// },
};
// Iconițele magazinelor (SVG simplificat): App Store = pătrat albastru cu „A”, Google Play = triunghiul în 4 culori, Steam = cerc închis cu roata dințată.
const ICON = {
  apple: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="5.5" fill="#1b8cf7"/><path d="M12 6 7.6 15.4M12 6l4.6 9.4M9 13.6h6M7.2 17.2h3.4M13.6 17.2h3.6" stroke="#fff" stroke-width="1.7" stroke-linecap="round" fill="none"/></svg>',
  google: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="#00c3ff" d="M3.6 2.3 13 12l-9.4 9.7c-.4-.3-.6-.8-.6-1.4V3.7c0-.6.2-1.1.6-1.4z"/><path fill="#00e676" d="M3.6 2.3c.4-.3 1-.3 1.6.1L16.7 9 13 12z"/><path fill="#ff3a44" d="M3.6 21.7c.4.3 1 .3 1.6 0L16.7 15 13 12z"/><path fill="#ffd500" d="m16.7 9 3.7 2.1c.8.5.8 1.3 0 1.8L16.7 15 13 12z"/></svg>',
  steam: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1b2838"/><circle cx="14.6" cy="9.6" r="3.9" fill="none" stroke="#c7d5e0" stroke-width="1.8"/><circle cx="14.6" cy="9.6" r="1.6" fill="#c7d5e0"/><circle cx="8.5" cy="15.4" r="2.3" fill="none" stroke="#c7d5e0" stroke-width="1.8"/><path d="m10.2 14 2.2-2.1" stroke="#c7d5e0" stroke-width="1.8" stroke-linecap="round"/></svg>',
};
const MIN_CHARS = 2;
const DEBOUNCE_MS = 350;

const readJson = (key) => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } };

export function mountTopbar(active) {
  const bar = document.createElement('header');
  bar.className = 'topbar';
  bar.innerHTML = `<a class="tb-brand" href="/">Trend<span>Radar</span></a>
    <div class="tb-search" role="search">
      <input class="tb-input" type="search" placeholder="Search any app or game…" aria-label="Search any app or game in App Store, Google Play and Steam" autocomplete="off" spellcheck="false" maxlength="80">
      <div class="tb-panel" hidden>
        <div class="tb-ctrl">
          <div class="tb-seg" role="group" aria-label="Stores">${FILTERS.map(([key, label]) => `<button type="button" data-s="${key}">${key === 'all' ? '' : `${ICON[key]} `}${label}</button>`).join('')}</div>
          <select class="tb-sel" aria-label="Country"></select>
        </div>
        <div class="tb-list" aria-live="polite"></div>
      </div>
    </div>
    <div class="tb-switch" role="navigation" aria-label="Switch tool">${LINKS.map(([key, label, href]) => (key === active ? `<a aria-current="page">${label}</a>` : `<a href="${href}">${label}</a>`)).join('')}</div>`;
  document.body.prepend(bar);
  mountSearch(bar.querySelector('.tb-search'));
}

function mountSearch(root) {
  const input = root.querySelector('.tb-input');
  const panel = root.querySelector('.tb-panel');
  const sel = root.querySelector('.tb-sel');
  const list = root.querySelector('.tb-list');
  const storeBtns = root.querySelectorAll('[data-s]');

  // Ultima alegere din panou (cheia tr_search2: cea veche tinea un singur magazin); la prima deschidere țara e cea a topurilor, magazinele „toate”.
  const saved = readJson('tr_search2');
  const state = {
    store: FILTERS.some(([k]) => k === saved.store) ? saved.store : 'all',
    cc: [saved.cc, readJson('tr_charts').cc].find((c) => COUNTRY_CODES.includes(c)) ?? 'us',
  };
  const persist = () => { try { localStorage.setItem('tr_search2', JSON.stringify(state)); } catch { /* fara stocare */ } };

  const where = (store, cc) => `${store === 'all' ? 'App Store + Google Play + Steam' : STORE[store].label} · ${flag(cc)} ${esc(countryName(cc))}`;
  const term = () => input.value.replace(/\s+/g, ' ').trim();
  const hint = () => `<div class="tb-msg">Searching ${where(state.store, state.cc)}<small>Type an app or game name (at least ${MIN_CHARS} letters)</small></div>`;
  const skeleton = () => Array.from({ length: 6 }, () => '<div class="tb-item tb-sk"><i class="tb-ico"></i><span class="tb-main"><i></i><i></i></span></div>').join('');

  function syncControls() {
    if (!sel.options.length) sel.innerHTML = countryOptions(COUNTRY_CODES);
    sel.value = state.cc;
    storeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.s === state.store)));
  }

  // Un app: iconițele magazinelor lui (fiecare cu legătura ei), numele, editorul, iar în dreapta nota și prețul pe magazin.
  function item(e) {
    const apps = e.apps.filter((a) => STORE[a.store]?.link.test(a.url ?? ''));
    const main = apps[0]?.url;
    const steam = apps.length === 1 && apps[0].store === 'steam'; // Steam dă o imagine lată (capsulă 231×87), nu o iconiță pătrată
    const icon = /^https:\/\//.test(e.icon)
      ? `<img class="tb-ico${steam ? ' tb-cap' : ''}" src="${esc(e.icon)}" alt="" loading="lazy" width="${steam ? 84 : 38}" height="${steam ? 32 : 38}">`
      : `<span class="tb-ico${steam ? ' tb-cap' : ''}"></span>`;
    const stores = apps.map((a) => `<a class="tb-st" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer" title="Open in ${STORE[a.store].label}" aria-label="Open in ${STORE[a.store].label}">${ICON[a.store]}</a>`).join('');
    const name = main ? `<a class="tb-name" href="${esc(main)}" target="_blank" rel="noopener noreferrer">${esc(e.name)}</a>` : `<span class="tb-name">${esc(e.name)}</span>`;
    const sub = [e.seller, e.genreName].filter(Boolean).map(esc).join(' · ');
    const lines = apps.map((a) => {
      const rating = a.rating ? `<span class="tb-rate"><span class="tb-star">★</span> ${a.rating.toFixed(1)}${a.ratings ? ` <span class="tb-dim">(${fmtCount(a.ratings)})</span>` : ''}</span>` : '';
      const score = a.metascore ? `<span class="tb-mc" title="Metacritic score">MC ${a.metascore}</span>` : '';
      const was = a.was ? `<s class="tb-was">${esc(a.was)}</s>` : '';
      const price = a.price == null ? '' : `<span class="tb-price${a.price === 'Free' ? '' : ' paid'}">${esc(a.price)}</span>`;
      return `<span class="tb-line">${apps.length > 1 ? `<span class="tb-mini">${ICON[a.store]}</span>` : ''}${rating}${score}${was}${price}</span>`;
    }).join('');
    return `<div class="tb-item"${main ? ` data-url="${esc(main)}"` : ''}>${icon}<span class="tb-main"><span class="tb-title">${stores}${name}</span><small>${sub}</small></span><span class="tb-meta">${lines}</span></div>`;
  }

  function render(data) {
    const n = data.results.length;
    const failed = Object.entries(data.errors ?? {}).map(([s, msg]) => `<div class="tb-note">${esc(STORE[s]?.label ?? s)} is unavailable right now, showing the other results only<small>${esc(msg)}</small></div>`).join('');
    if (!n) return `${failed}<div class="tb-msg">No apps found for “${esc(data.term)}”<small>${where(data.store, data.country)}</small></div>`;
    return `${failed}<div class="tb-count">${n} app${n === 1 ? '' : 's'} for “${esc(data.term)}” · ${where(data.store, data.country)}</div>${data.results.map(item).join('')}`;
  }

  let timer = 0;
  let controller = null;
  let token = 0; // un răspuns întârziat (alt text scris între timp) nu suprascrie rezultatele
  async function run() {
    clearTimeout(timer);
    controller?.abort();
    const q = term();
    if (q.length < MIN_CHARS) { token++; list.innerHTML = hint(); return; }
    const me = ++token;
    controller = new AbortController();
    list.innerHTML = skeleton();
    try {
      const res = await fetch(`/search-api?${new URLSearchParams({ store: state.store, cc: state.cc, q })}`, { signal: controller.signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      if (me === token) list.innerHTML = render(data);
    } catch (err) {
      if (err.name === 'AbortError' || me !== token) return;
      list.innerHTML = `<div class="tb-msg tb-bad">${esc(err.message)}<button type="button" class="tb-retry">Try again</button></div>`;
    }
  }

  const items = () => [...list.querySelectorAll('a.tb-name')];
  const open = () => { if (panel.hidden) { panel.hidden = false; if (term().length >= MIN_CHARS && !list.querySelector('.tb-item')) run(); } };
  const close = () => { panel.hidden = true; };
  const refresh = () => { syncControls(); persist(); if (term().length >= MIN_CHARS) run(); else list.innerHTML = hint(); };

  input.addEventListener('focus', open);
  input.addEventListener('input', () => {
    open();
    clearTimeout(timer);
    if (term().length < MIN_CHARS) return run(); // golește lista dacă s-a șters textul
    timer = setTimeout(run, DEBOUNCE_MS);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); open(); run(); }
    else if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown') { const first = items()[0]; if (first) { e.preventDefault(); first.focus(); } }
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { close(); input.focus(); return; }
    const all = items();
    const i = all.indexOf(document.activeElement);
    if (i < 0 || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && i === 0) input.focus(); else all[Math.min(all.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
  });
  list.addEventListener('click', (e) => {
    if (e.target.closest('.tb-retry')) return run();
    const row = e.target.closest('.tb-item[data-url]'); // clic oriunde în rând (nu pe o legătură) deschide appul
    if (row && !e.target.closest('a')) window.open(row.dataset.url, '_blank', 'noopener,noreferrer');
  });
  storeBtns.forEach((b) => b.addEventListener('click', () => { state.store = b.dataset.s; refresh(); input.focus(); }));
  sel.addEventListener('change', () => { state.cc = sel.value; refresh(); });
  // Închide la clic în afara căutării sau când focusul pleacă (Tab).
  document.addEventListener('mousedown', (e) => { if (!root.contains(e.target)) close(); });
  root.addEventListener('focusout', (e) => { if (e.relatedTarget && !root.contains(e.relatedTarget)) close(); });
  // Pagina topurilor anunță țara topului afișat.
  window.addEventListener('tr:context', (e) => {
    const cc = e.detail?.cc;
    if (!COUNTRY_CODES.includes(cc) || cc === state.cc) return;
    state.cc = cc;
    syncControls();
    persist();
    if (!panel.hidden && term().length >= MIN_CHARS) run(); else if (term().length < MIN_CHARS) list.innerHTML = hint();
  });

  syncControls();
  list.innerHTML = hint();
}
