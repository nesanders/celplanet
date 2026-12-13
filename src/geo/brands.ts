// The colours of real chains, so a mapped Shell, Пятёрочка or 7-Eleven wears its own livery (on
// its shop sign, a petrol station's canopy, a supermarket's fascia) instead of a colour picked from
// a hash of its name. Main colour first, then the accent. Matched on the OSM brand (or the name)
// with case, accents and punctuation ignored, so "SHELL", "Shell Select" and "Shell" all find it.

const B: Record<string, [string, string]> = {
  // fuel
  shell: ['#ffd500', '#dd1d21'], bp: ['#009b3a', '#ffe600'], esso: ['#e1251b', '#0d3a8c'], exxon: ['#e1251b', '#0d3a8c'], mobil: ['#0d3a8c', '#e1251b'],
  chevron: ['#0054a4', '#e21836'], texaco: ['#e31837', '#1a1a1a'], total: ['#ed0000', '#ff7f00'], totalenergies: ['#ed0000', '#2e5bab'],
  'лукойл': ['#e31e24', '#ffffff'], lukoil: ['#e31e24', '#ffffff'], 'роснефть': ['#ffd200', '#1a1a1a'], rosneft: ['#ffd200', '#1a1a1a'],
  'газпромнефть': ['#0079c1', '#ffffff'], gazpromneft: ['#0079c1', '#ffffff'], 'татнефть': ['#00a650', '#ffffff'],
  petrobras: ['#008542', '#ffd100'], pemex: ['#006847', '#ce1126'], repsol: ['#ff8200', '#e30613'], cepsa: ['#e30613', '#ffffff'],
  eni: ['#ffd100', '#1a1a1a'], agip: ['#ffd100', '#1a1a1a'], q8: ['#0078c1', '#f39200'], aral: ['#0063b4', '#ffffff'], jet: ['#ffd900', '#0047ab'],
  omv: ['#0b2f6b', '#7ac143'], circlek: ['#ee2e24', '#f7941d'], petronas: ['#00a19c', '#ffffff'], caltex: ['#e31837', '#0054a4'],
  indianoil: ['#f37022', '#003a80'], ypf: ['#0055a4', '#ffffff'], copec: ['#e30613', '#004b93'], neste: ['#003d7c', '#ffffff'], adnoc: ['#0072bc', '#ffffff'],
  // supermarkets and corner shops
  'пятерочка': ['#e31e24', '#00a650'], 'магнит': ['#e30613', '#ffffff'], 'перекресток': ['#00843d', '#ffd200'], 'вкусвилл': ['#3bb44a', '#ffffff'],
  'дикси': ['#f58220', '#ffffff'], 'ашан': ['#e2001a', '#00a650'], auchan: ['#e2001a', '#00a650'], lidl: ['#0050aa', '#fff000'], aldi: ['#00005f', '#f39200'],
  carrefour: ['#004e9f', '#e2001a'], tesco: ['#00539f', '#ee1c2e'], sainsburys: ['#f06c00', '#ffffff'], asda: ['#78be20', '#ffffff'], coop: ['#00b1e7', '#ffffff'],
  morrisons: ['#ffd900', '#00563f'], waitrose: ['#5c8a1e', '#ffffff'], spar: ['#e30613', '#00843d'], rewe: ['#cc071e', '#ffffff'], edeka: ['#ffd400', '#003b79'],
  kaufland: ['#e10915', '#ffffff'], netto: ['#ffd400', '#e30613'], penny: ['#cd1316', '#ffd400'], albertheijn: ['#00a0e2', '#ffffff'], jumbo: ['#ffd200', '#1a1a1a'],
  monoprix: ['#e2001a', '#1a1a1a'], franprix: ['#ff6a00', '#ffffff'], intermarche: ['#e2001a', '#ffffff'], mercadona: ['#008c45', '#ffffff'], dia: ['#e30613', '#ffffff'],
  biedronka: ['#e2001a', '#ffd400'], zabka: ['#00843d', '#ffffff'], billa: ['#ffd400', '#e30613'], migros: ['#ff6600', '#ffffff'],
  walmart: ['#0071ce', '#ffc220'], target: ['#cc0000', '#ffffff'], costco: ['#e31837', '#005daa'], wholefoods: ['#00674b', '#ffffff'], traderjoes: ['#d21033', '#ffffff'],
  safeway: ['#e31837', '#ffffff'], kroger: ['#0f4c97', '#ffffff'], cvs: ['#cc0000', '#ffffff'], walgreens: ['#e31837', '#ffffff'], boots: ['#05054b', '#ffffff'],
  oxxo: ['#e30613', '#ffd100'], seveneleven: ['#f58220', '#008163'], '7eleven': ['#f58220', '#008163'], familymart: ['#0067b1', '#00a73c'], lawson: ['#0068b7', '#ffffff'],
  ministop: ['#ffd400', '#0050a0'], cu: ['#652d90', '#9bc93c'], gs25: ['#0091d0', '#ffffff'], woolworths: ['#00a651', '#ffffff'], coles: ['#e01a22', '#ffffff'],
  countdown: ['#00a651', '#ffffff'], pickneerpay: ['#0057a8', '#e30613'], shoprite: ['#e30613', '#ffffff'], fairprice: ['#0055a5', '#e30613'],
  // food and coffee
  mcdonalds: ['#da291c', '#ffc72c'], burgerking: ['#d62300', '#ff8732'], kfc: ['#e4002b', '#ffffff'], subway: ['#008c15', '#ffc600'], dominos: ['#006491', '#e31837'],
  pizzahut: ['#ee3124', '#ffffff'], starbucks: ['#00704a', '#ffffff'], dunkin: ['#ff671f', '#da1884'], timhortons: ['#c8102e', '#ffffff'], costa: ['#6d1f37', '#ffffff'],
  pret: ['#862633', '#ffffff'], pretamanger: ['#862633', '#ffffff'], wendys: ['#e2203d', '#ffffff'], tacobell: ['#702082', '#ffffff'], chipotle: ['#451400', '#ffffff'],
  'вкусноиточка': ['#ff8a00', '#16a34a'], 'шоколадница': ['#5a2d1a', '#ffffff'], 'теремок': ['#c8102e', '#ffd200'], 'кофехауз': ['#5a2d1a', '#ffffff'],
  greggs: ['#00538b', '#fbb900'], nandos: ['#d71920', '#000000'], lotteria: ['#e60012', '#ffffff'], mosburger: ['#d6001c', '#ffffff'], yoshinoya: ['#f39800', '#1a1a1a'],
  // banks and phones
  'сбербанк': ['#21a038', '#ffffff'], 'сбер': ['#21a038', '#ffffff'], sberbank: ['#21a038', '#ffffff'], 'втб': ['#002882', '#ffffff'], 'альфабанк': ['#ef3124', '#ffffff'],
  'тинькофф': ['#ffdd2d', '#1a1a1a'], 'тбанк': ['#ffdd2d', '#1a1a1a'], hsbc: ['#db0011', '#ffffff'], santander: ['#ec0000', '#ffffff'], barclays: ['#00aeef', '#ffffff'],
  deutschebank: ['#0018a8', '#ffffff'], ing: ['#ff6200', '#ffffff'], bbva: ['#004481', '#ffffff'], chase: ['#117aca', '#ffffff'], bankofamerica: ['#e31837', '#012169'],
  wellsfargo: ['#d71e28', '#ffcd41'], citibank: ['#003b70', '#ee1c25'], 'мтс': ['#e30611', '#ffffff'], mts: ['#e30611', '#ffffff'], 'билайн': ['#ffc800', '#1a1a1a'],
  beeline: ['#ffc800', '#1a1a1a'], 'мегафон': ['#00b956', '#731982'], megafon: ['#00b956', '#731982'], vodafone: ['#e60000', '#ffffff'], orange: ['#ff7900', '#1a1a1a'],
  tmobile: ['#e20074', '#ffffff'], telekom: ['#e20074', '#ffffff'], '3': ['#1a1a1a', '#ffffff'], o2: ['#0019a5', '#ffffff'], movistar: ['#019df4', '#ffffff'],
};

/** lower case, no accents or punctuation (ё reads as е) */
export const normBrand = (s: string) => s.toLowerCase().replace(/ё/g, 'е').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^\p{L}\p{N}\s]/gu, '');

/** the chain's [main, accent] colours, if it's one we know */
export function brandColours(...names: (string | undefined)[]): [string, string] | null {
  for (const n of names) {
    if (!n) continue;
    const w = normBrand(n).split(/\s+/).filter(Boolean);
    if (!w.length) continue;
    // the whole name, then its first two words, then the first ("Tesco Express", "Shell Select")
    for (const k of [w.join(''), w.slice(0, 2).join(''), w[0]]) {
      const hit = B[k];
      if (hit && (k.length > 2 || w.length === 1)) return hit;
    }
  }
  return null;
}

// Bus liveries of operators whose colours are part of the city's look, by operator= / network=
// on the bus routes through the square
const TRANSIT: Record<string, number[]> = {
  transportforlondon: [0xe0202a], tfl: [0xe0202a], londonbuses: [0xe0202a],
  bvg: [0xf0d722], berlinerverkehrsbetriebe: [0xf0d722],
  ratp: [0xf6f6f2, 0x3cd38a],
  mta: [0xf6f6f2, 0x2f63d8], mtanewyorkcitytransit: [0xf6f6f2, 0x2f63d8], mtabus: [0xf6f6f2, 0x2f63d8], newyorkcitytransit: [0xf6f6f2, 0x2f63d8],
  best: [0xd8323c], brihanmumbaielectricsupplyandtransport: [0xd8323c],
  carris: [0xffd24a],
  ttc: [0xd8323c, 0xf6f6f2], torontotransitcommission: [0xd8323c, 0xf6f6f2],
  kmb: [0xd8323c, 0xf6f6f2], kowloonmotorbus: [0xd8323c, 0xf6f6f2], '九龍巴士': [0xd8323c, 0xf6f6f2], citybus: [0xffd24a], '城巴': [0xffd24a],
  sbstransit: [0x3cd38a], smrtbuses: [0x3cd38a], lta: [0x3cd38a],
  toei: [0xf6f6f2, 0x3cd38a], '東京都交通局': [0xf6f6f2, 0x3cd38a], '都営バス': [0xf6f6f2, 0x3cd38a],
  sl: [0xe0202a, 0x2f63d8], storstockholmslokaltrafik: [0xe0202a, 0x2f63d8],
};

/** bus paint for the operators running the routes through the square, if any are known */
export function transitLivery(operators: [string, number][] | undefined): number[] | null {
  if (!operators?.length) return null;
  const out: number[] = [];
  let known = 0, total = 0;
  for (const [op, n] of operators) {
    total += n;
    let hit: number[] | undefined;
    for (const part of op.split('|')) {
      const w = normBrand(part).split(/\s+/).filter(Boolean);
      hit ??= TRANSIT[w.join('')] ?? TRANSIT[w[0] ?? ''];
    }
    if (!hit) continue;
    known += n;
    for (let i = 0; i < Math.min(4, n); i++) out.push(...hit);
  }
  // most of the routes have to be ones we know, or the city's other operators get painted over
  return known >= total * 0.5 ? out : null;
}
