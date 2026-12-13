// What language the street speaks: shop signs, posters and some of the graffiti in the local
// language and script. Kept light: signs mix local words with the international ones every city
// has (CAFE, PIZZA, KARAOKE), and most graffiti stays in Latin letters, as it does in most places.
// Picked by country (src/geo/country.ts), with a few countries split by language region.

import { countryAt } from './country';

export interface Locale {
  id: string;
  /** local shop-sign words */
  signs: string[];
  /** share of signs drawn from `signs` (the rest are the international set) */
  mix: number;
  /** local graffiti words, used for about a third of tags */
  tags: string[];
  /** "tonight" for gig posters */
  tonight: string;
  /** a non-Latin script needs a heavier system-font fallback */
  script?: 'cjk' | 'arabic' | 'hebrew' | 'thai' | 'devanagari' | 'cyrillic' | 'greek';
  rtl?: boolean;
}

const L: Record<string, Locale> = {
  en: { id: 'en', signs: [], mix: 0, tags: [], tonight: 'TONIGHT' },
  ja: { id: 'ja', signs: ['ラーメン', '寿司', '居酒屋', 'カフェ', '本屋', '薬局', 'カラオケ', '焼肉', '喫茶', '古着', 'うどん', 'パン', '餃子', 'たこ焼き'], mix: 0.75, tags: ['カオス', 'ヤバイ', '夜行', '風'], tonight: '今夜', script: 'cjk' },
  zhs: { id: 'zh-Hans', signs: ['面馆', '药房', '书店', '咖啡', '饺子', '火锅', '奶茶', '便利店', '烧烤', '包子', '小吃', '超市'], mix: 0.75, tags: ['龙', '飞', '酷'], tonight: '今晚', script: 'cjk' },
  zht: { id: 'zh-Hant', signs: ['茶餐廳', '麵家', '藥房', '書店', '咖啡', '餃子', '火鍋', '奶茶', '便利店', '金舖', '茶樓', '燒臘', '涼茶', '粥麵'], mix: 0.75, tags: ['龍', '飛', '型'], tonight: '今晚', script: 'cjk' },
  ko: { id: 'ko', signs: ['치킨', '카페', '노래방', '편의점', '분식', '약국', '서점', '고기', '빵집', 'PC방', '떡볶이', '호프'], mix: 0.75, tags: ['대박', '서울'], tonight: '오늘밤', script: 'cjk' },
  th: { id: 'th', signs: ['กาแฟ', 'ก๋วยเตี๋ยว', 'ร้านยา', 'ข้าวมันไก่', 'นวด', 'ส้มตำ', 'ชาไทย'], mix: 0.65, tags: [], tonight: 'คืนนี้', script: 'thai' },
  vi: { id: 'vi', signs: ['PHỞ', 'BÁNH MÌ', 'CÀ PHÊ', 'NHÀ THUỐC', 'TẠP HÓA', 'CƠM TẤM', 'BIA HƠI', 'BÚN CHẢ'], mix: 0.7, tags: ['PHỐ'], tonight: 'TỐI NAY' },
  id: { id: 'id', signs: ['WARUNG', 'KOPI', 'APOTEK', 'BAKSO', 'NASI GORENG', 'SATE', 'TOKO', 'MIE AYAM', 'MARTABAK'], mix: 0.65, tags: ['JALAN'], tonight: 'MALAM INI' },
  hi: { id: 'hi', signs: ['चाय', 'मिठाई', 'किराना', 'दवाखाना', 'CHAI', 'SWEETS', 'DHABA', 'MOBILE', 'TAILOR', 'CHEMIST'], mix: 0.6, tags: ['DESI'], tonight: 'आज रात', script: 'devanagari' },
  ar: { id: 'ar', signs: ['مقهى', 'صيدلية', 'مخبز', 'شاورما', 'حلويات', 'مطعم', 'بقالة', 'فلافل', 'عصير'], mix: 0.7, tags: ['حرية', 'سلام', 'شارع'], tonight: 'الليلة', script: 'arabic', rtl: true },
  fa: { id: 'fa', signs: ['کافه', 'نانوایی', 'داروخانه', 'کباب', 'شیرینی', 'آبمیوه'], mix: 0.7, tags: ['آزادی'], tonight: 'امشب', script: 'arabic', rtl: true },
  he: { id: 'he', signs: ['קפה', 'מאפייה', 'פלאפל', 'מכולת', 'פיצה', 'בירה', 'פרחים'], mix: 0.65, tags: [], tonight: 'הלילה', script: 'hebrew', rtl: true },
  tr: { id: 'tr', signs: ['KAHVE', 'BÜFE', 'BAKKAL', 'ECZANE', 'KEBAP', 'BÖREK', 'LOKANTA', 'BERBER', 'SİMİT'], mix: 0.7, tags: ['SOKAK'], tonight: 'BU GECE' },
  ru: { id: 'ru', signs: ['КАФЕ', 'АПТЕКА', 'ПРОДУКТЫ', 'ШАУРМА', 'ПИВО', 'ЦВЕТЫ', 'КНИГИ', 'БАР', 'ПЕКАРНЯ', 'ПЕЛЬМЕНИ'], mix: 0.7, tags: ['ДВИЖ', 'ХАОС'], tonight: 'СЕГОДНЯ', script: 'cyrillic' },
  uk: { id: 'uk', signs: ['КАВА', 'АПТЕКА', 'ПРОДУКТИ', 'ПЕКАРНЯ', 'КВІТИ', 'КНИГИ', 'БАР', 'ВАРЕНИКИ'], mix: 0.7, tags: ['ВОЛЯ'], tonight: 'СЬОГОДНІ', script: 'cyrillic' },
  el: { id: 'el', signs: ['ΚΑΦΕ', 'ΦΑΡΜΑΚΕΙΟ', 'ΦΟΥΡΝΟΣ', 'ΣΟΥΒΛΑΚΙ', 'ΤΑΒΕΡΝΑ', 'ΠΕΡΙΠΤΕΡΟ', 'ΓΥΡΟΣ'], mix: 0.7, tags: ['ΧΑΟΣ'], tonight: 'ΑΠΟΨΕ', script: 'greek' },
  de: { id: 'de', signs: ['BÄCKEREI', 'APOTHEKE', 'KIOSK', 'IMBISS', 'BÜCHER', 'FRISEUR', 'KNEIPE', 'SPÄTI', 'METZGEREI'], mix: 0.6, tags: ['KIEZ'], tonight: 'HEUTE' },
  fr: { id: 'fr', signs: ['BOULANGERIE', 'PHARMACIE', 'TABAC', 'BRASSERIE', 'LIBRAIRIE', 'FLEURISTE', 'CRÊPERIE', 'FROMAGERIE', 'ÉPICERIE'], mix: 0.6, tags: ['CHAOS', 'RUE'], tonight: 'CE SOIR' },
  es: { id: 'es', signs: ['PANADERÍA', 'FARMACIA', 'CAFETERÍA', 'LIBRERÍA', 'FRUTERÍA', 'CERVECERÍA', 'TAPAS', 'CHURROS', 'BODEGA'], mix: 0.6, tags: ['BARRIO', 'CALLE'], tonight: 'ESTA NOCHE' },
  mx: { id: 'es-MX', signs: ['TAQUERÍA', 'FARMACIA', 'PANADERÍA', 'ABARROTES', 'TORTAS', 'PALETERÍA', 'ELOTES', 'JUGOS', 'MERCADO'], mix: 0.65, tags: ['BARRIO', 'CALLE'], tonight: 'HOY' },
  it: { id: 'it', signs: ['PANIFICIO', 'FARMACIA', 'GELATERIA', 'PIZZERIA', 'TABACCHI', 'TRATTORIA', 'LIBRERIA', 'ALIMENTARI', 'ENOTECA'], mix: 0.65, tags: ['STRADA'], tonight: 'STASERA' },
  pt: { id: 'pt', signs: ['PADARIA', 'FARMÁCIA', 'PASTELARIA', 'LIVRARIA', 'TASCA', 'MERCEARIA', 'CERVEJARIA'], mix: 0.6, tags: ['RUA'], tonight: 'HOJE' },
  br: { id: 'pt-BR', signs: ['PADARIA', 'FARMÁCIA', 'LANCHONETE', 'AÇAÍ', 'BOTECO', 'SORVETERIA', 'PASTEL', 'CHURRASCO', 'MERCADINHO'], mix: 0.65, tags: ['PIXO', 'RUA'], tonight: 'HOJE' },
  nl: { id: 'nl', signs: ['BAKKERIJ', 'APOTHEEK', 'SNACKBAR', 'FRIETEN', 'BOEKHANDEL', 'KAAS', 'KAPPER', 'FIETSEN'], mix: 0.6, tags: ['STRAAT'], tonight: 'VANAVOND' },
  pl: { id: 'pl', signs: ['APTEKA', 'PIEKARNIA', 'SKLEP', 'KWIACIARNIA', 'PIEROGI', 'KAWIARNIA', 'KSIĘGARNIA'], mix: 0.65, tags: [], tonight: 'DZIŚ' },
  cs: { id: 'cs', signs: ['LÉKÁRNA', 'PEKÁRNA', 'POTRAVINY', 'HOSPODA', 'KAVÁRNA', 'KNIHY', 'PIVO'], mix: 0.65, tags: [], tonight: 'DNES' },
  sv: { id: 'sv', signs: ['BAGERI', 'APOTEK', 'KAFFE', 'KIOSK', 'BOKHANDEL', 'FRISÖR', 'KONDITORI'], mix: 0.6, tags: [], tonight: 'IKVÄLL' },
  no: { id: 'no', signs: ['BAKERI', 'APOTEK', 'KAFFE', 'KIOSK', 'BOKHANDEL', 'FRISØR'], mix: 0.6, tags: [], tonight: 'I KVELD' },
  da: { id: 'da', signs: ['BAGERI', 'APOTEK', 'KAFFE', 'KIOSK', 'BOGHANDEL', 'FRISØR', 'SMØRREBRØD'], mix: 0.6, tags: [], tonight: 'I AFTEN' },
  fi: { id: 'fi', signs: ['LEIPOMO', 'APTEEKKI', 'KAHVILA', 'KIRJAKAUPPA', 'KAUPPA', 'PARTURI'], mix: 0.6, tags: [], tonight: 'TÄNÄÄN' },
  sw: { id: 'sw', signs: ['DUKA', 'HOTELI', 'CHAI', 'DAWA', 'NYAMA CHOMA', 'MAMA MBOGA', 'KINYOZI'], mix: 0.5, tags: [], tonight: 'LEO USIKU' },
};

/** [latS, latN, lonW, lonE, locale]: first match wins, so small places go before the big boxes */
const BOX: [number, number, number, number, string][] = [
  [22.1, 22.6, 113.8, 114.5, 'zht'], // Hong Kong
  [22.05, 22.25, 113.5, 113.65, 'zht'], // Macau
  [21.8, 25.4, 119.9, 122.1, 'zht'], // Taiwan
  [1.15, 1.5, 103.6, 104.1, 'en'], // Singapore (English signs, mostly)
  [33, 39, 124, 130, 'ko'], // South Korea (before Japan's box)
  [42.3, 50, 130.5, 139, 'ru'], // Vladivostok and the Russian coast
  [24, 46, 123, 146, 'ja'], // Japan
  [8.3, 22.4, 102, 110, 'vi'], // Vietnam (before China's box)
  [22.4, 23.4, 102.1, 106, 'vi'],
  [41.5, 52.2, 87.7, 120, 'en'], // Mongolia (no sign set of its own)
  [18, 54, 73, 135, 'zhs'], // China
  [5.5, 20.5, 97.3, 105.7, 'th'], // Thailand
  [-11, 6, 95, 141, 'id'], // Indonesia
  [1, 7.5, 99.5, 119.5, 'id'], // Malaysia (Malay reads close enough)
  [6, 36, 68, 89, 'hi'], // India
  [29.4, 33.4, 34.2, 35.9, 'he'], // Israel (Arabic around it below)
  [34.5, 35.8, 32.2, 34.7, 'el'], // Cyprus
  [27, 40, 48.5, 63.5, 'fa'], // Iran (clear of the Gulf states and Iraq)
  [25.2, 27, 57, 63.5, 'fa'],
  [35.5, 40, 44, 48.5, 'fa'],
  [36, 42.1, 26, 45, 'tr'], // Turkey
  [12, 35.95, -17, -1.5, 'ar'], // Morocco, Mauritania, the western Sahara (south of Gibraltar)
  [12, 37.4, -1.5, 11.6, 'ar'], // Algeria, Tunisia
  [12, 33.5, 11.6, 36, 'ar'], // Libya, Egypt, Sudan
  [12, 37.4, 34, 60, 'ar'], // the Levant, Iraq, Arabia
  [34.8, 41.8, 19.3, 28.3, 'el'], // Greece
  [44.3, 52.4, 22, 40.3, 'uk'], // Ukraine
  [41, 82, 27, 180, 'ru'], // Russia and neighbours that read Cyrillic
  [48.5, 50.3, 12, 18.9, 'cs'], // Czechia (before Poland's box)
  [50.3, 51.05, 14.2, 16.5, 'cs'],
  [49, 55, 14.1, 24.2, 'pl'], // Poland
  [36, 47.1, 6.6, 18.6, 'it'], // Italy
  [36.9, 42.2, -9.6, -6.2, 'pt'], // Portugal
  [36, 43.8, -9.4, 3.4, 'es'], // Spain
  [50.7, 53.6, 3.3, 7.3, 'nl'], // Netherlands
  [49.5, 51.5, 2.5, 6.4, 'fr'], // Belgium (French for simplicity)
  [42.3, 51.1, -5, 8.2, 'fr'], // France
  [45.8, 47.8, 5.9, 7.2, 'fr'], // French-speaking Switzerland
  [45.8, 47.8, 7.2, 10.5, 'de'], // the rest of Switzerland
  [46.4, 55.1, 5.9, 17.2, 'de'], // Germany, Austria
  [54.5, 57.8, 8, 15.2, 'da'], // Denmark
  [55.3, 69.1, 11, 24.2, 'sv'], // Sweden
  [57.9, 71.2, 4.5, 31.1, 'no'], // Norway
  [59.7, 70.1, 20.5, 31.6, 'fi'], // Finland
  [45, 62, -75, -57, 'fr'], // Quebec
  // Mexico, kept south of the US border
  [14.5, 25.8, -118.4, -86.7, 'mx'],
  [25.8, 31.3, -115, -106.5, 'mx'],
  [29, 32.6, -117.2, -114.8, 'mx'],
  [25.8, 29.8, -106.5, -100, 'mx'],
  [-27.6, -22, -58.8, -54.6, 'es'], // Paraguay (before Brazil)
  [-35, -30, -58.5, -53, 'es'], // Uruguay
  [-34, 5.3, -60, -34.7, 'br'], // Brazil, east
  [-11, 5.3, -74, -60, 'br'], // Brazil, the Amazon
  [-56, 13, -82, -34, 'es'], // the rest of South America
  [7, 23.5, -92, -59, 'es'], // Central America and the Caribbean (roughly)
  [-12, 5, 29, 42, 'sw'], // Kenya, Tanzania, Uganda
];

/** the language of a country's streets (the boxes above are the fallback before the grid loads) */
const BY_COUNTRY: Record<string, string> = {};
for (const [id, codes] of Object.entries({
  ja: 'JP', zhs: 'CN', zht: 'HK MO TW', ko: 'KR KP', th: 'TH', vi: 'VN', id: 'ID MY BN', hi: 'IN NP',
  ar: 'MA DZ TN LY EG SD SA AE QA KW BH OM YE JO SY LB IQ PS MR EH', fa: 'IR AF', he: 'IL', tr: 'TR', ru: 'RU BY KZ KG',
  uk: 'UA', el: 'GR CY', de: 'DE AT LI', fr: 'FR MC LU SN CI ML BF NE GN TG BJ CM HT', es: 'ES AR CL UY PY CO VE EC PE BO CU DO PR GT SV HN NI CR PA AD',
  mx: 'MX', it: 'IT SM VA', pt: 'PT AO MZ CV', br: 'BR', nl: 'NL SR', pl: 'PL', cs: 'CZ SK', sv: 'SE AX', no: 'NO', da: 'DK FO', fi: 'FI', sw: 'KE TZ UG',
})) for (const c of codes.split(' ')) BY_COUNTRY[c] = id;

export function localeAt(lat: number, lon: number): Locale {
  const c = countryAt(lat, lon);
  if (c) {
    // countries that speak more than one language down the street
    if (c === 'CA') return lat > 45 && lon > -79.5 && lon < -57 ? L.fr : L.en; // Quebec
    if (c === 'CH') return lon < 7.2 ? L.fr : lon > 8.4 && lat < 46.4 ? L.it : L.de;
    if (c === 'BE') return lat > 50.77 && !(lat < 50.92 && lon > 4.3 && lon < 4.45) ? L.nl : L.fr; // Flanders; Brussels reads French
    const id = BY_COUNTRY[c];
    if (id) return L[id];
    if (c !== '') return L.en;
  }
  for (const [s, n, w, e, id] of BOX) if (lat >= s && lat <= n && lon >= w && lon <= e) return L[id];
  return L.en;
}

/** a heavy font stack for a script the display fonts don't cover */
export function scriptFont(loc: Locale, latin: string): string {
  switch (loc.script) {
    case 'cjk': return `"Noto Sans CJK JP", "Noto Sans JP", "Hiragino Kaku Gothic ProN", "Hiragino Sans", "Yu Gothic", "Meiryo", "PingFang TC", "Microsoft JhengHei", "Malgun Gothic", "WenQuanYi Zen Hei", sans-serif`;
    case 'arabic': return `"Noto Kufi Arabic", "Noto Sans Arabic", "Geeza Pro", "Tahoma", "Segoe UI", sans-serif`;
    case 'hebrew': return `"Noto Sans Hebrew", "Arial Hebrew", "Arial", sans-serif`;
    case 'thai': return `"Noto Sans Thai", "Thonburi", "Leelawadee UI", "Tahoma", sans-serif`;
    case 'devanagari': return `"Noto Sans Devanagari", "Kohinoor Devanagari", "Nirmala UI", "Mangal", sans-serif`;
    // Bungee and Permanent Marker have no Cyrillic or Greek: a heavy sans reads best
    case 'cyrillic': case 'greek': return `"Arial Black", "Helvetica Neue", "Arial", "DejaVu Sans", sans-serif`;
    default: return latin;
  }
}

/** does this word need the script font? (Latin, incl. accents, doesn't) */
export const nonLatin = (w: string) => /[^\u0000-ɏḀ-ỿ\s!?.'&-]/.test(w);
