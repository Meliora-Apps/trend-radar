// Tarile si categoriile Google Play pentru pagina Top Charts (web/charts.html, src/local/charts.js).
// Verificate live la 2026-12-09 cu google-play-scraper: topul gratuit al fiecarei tari a intors cel putin 50 de app-uri si
// a fost diferit de cel din US (altfel Google il inlocuieste in tacere), iar fiecare categorie a intors cel putin 20 (US).
// Verificarea: completa. Respinse - tari: niciuna; categorii: niciuna.
export const PLAY_COUNTRIES = [
  'us', 'gb', 'ca', 'au', 'nz', 'ie', 'de', 'fr', 'it', 'es', 'pt', 'nl', 'be', 'at', 'ch', 'lu', 'se', 'no', 'dk',
  'fi', 'is', 'pl', 'cz', 'sk', 'hu', 'ro', 'bg', 'gr', 'hr', 'si', 'rs', 'ua', 'md', 'lt', 'lv', 'ee', 'tr', 'il',
  'ae', 'sa', 'qa', 'kw', 'eg', 'za', 'ng', 'ke', 'ma', 'tn', 'dz', 'in', 'pk', 'lk', 'np', 'id', 'my', 'th', 'vn',
  'ph', 'sg', 'hk', 'tw', 'jp', 'kr', 'cn', 'kz', 'uz', 'az', 'ge', 'am', 'by', 'ru', 'mx', 'br', 'ar', 'cl', 'co',
  'pe', 'uy', 'ec', 'do', 'cr', 'pa', 'gt', 'hn', 'sv', 'ni', 'bo', 'py', 'jm', 'tt', 'cy', 'mt', 'al', 'mk', 'ba',
  'me'
];

export const PLAY_CATEGORIES = [
  'APPLICATION', 'ANDROID_WEAR', 'ART_AND_DESIGN', 'AUTO_AND_VEHICLES', 'BEAUTY', 'BOOKS_AND_REFERENCE', 'BUSINESS',
  'COMICS', 'COMMUNICATION', 'DATING', 'EDUCATION', 'ENTERTAINMENT', 'EVENTS', 'FINANCE', 'FOOD_AND_DRINK',
  'HEALTH_AND_FITNESS', 'HOUSE_AND_HOME', 'LIBRARIES_AND_DEMO', 'LIFESTYLE', 'MAPS_AND_NAVIGATION', 'MEDICAL',
  'MUSIC_AND_AUDIO', 'NEWS_AND_MAGAZINES', 'PARENTING', 'PERSONALIZATION', 'PHOTOGRAPHY', 'PRODUCTIVITY', 'SHOPPING',
  'SOCIAL', 'SPORTS', 'TOOLS', 'TRAVEL_AND_LOCAL', 'VIDEO_PLAYERS', 'WATCH_FACE', 'WEATHER', 'GAME', 'GAME_ACTION',
  'GAME_ADVENTURE', 'GAME_ARCADE', 'GAME_BOARD', 'GAME_CARD', 'GAME_CASINO', 'GAME_CASUAL', 'GAME_EDUCATIONAL',
  'GAME_MUSIC', 'GAME_PUZZLE', 'GAME_RACING', 'GAME_ROLE_PLAYING', 'GAME_SIMULATION', 'GAME_SPORTS', 'GAME_STRATEGY',
  'GAME_TRIVIA', 'GAME_WORD', 'FAMILY'
];

// GAME_PUZZLE -> „Puzzle”, BOOKS_AND_REFERENCE -> „Books & Reference”, GAME -> „Games”
export function playCategoryLabel(key) {
  if (key === 'GAME') return 'Games';
  const words = key.replace(/^GAME_/, '').split('_').map((w) => (w === 'AND' ? '&' : w.charAt(0) + w.slice(1).toLowerCase()));
  return words.join(' ');
}
