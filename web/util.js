// Ajutoare comune paginii Top Charts (web/charts.js) si barii de sus cu cautare (web/topbar.js), doar varianta locala.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const fmtCount = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
export const flag = (cc) => String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 127397 + c.charCodeAt(0)));
// [{ cc, name }] in ordine alfabetica, dupa numele tarii in engleza
export const countriesOf = (list) => list.map((cc) => ({ cc, name: regionNames.of(cc.toUpperCase()) ?? cc.toUpperCase() })).sort((a, b) => a.name.localeCompare(b.name));
export const countryName = (cc) => regionNames.of(cc.toUpperCase()) ?? cc.toUpperCase();
export const countryOptions = (list) => countriesOf(list).map((c) => `<option value="${c.cc}">${flag(c.cc)}  ${esc(c.name)}</option>`).join('');
