// Intermediarul cautarii iTunes (api/itunes-search.js pe Vercel), din variabilele Convex SEARCH_PROXY_URL si
// SEARCH_PROXY_SECRET. Fara ele (ex. dev), cautarea merge direct la Apple, ca inainte.
export function searchProxy() {
  const url = process.env.SEARCH_PROXY_URL;
  const secret = process.env.SEARCH_PROXY_SECRET;
  return url && secret ? { url, secret } : null;
}
