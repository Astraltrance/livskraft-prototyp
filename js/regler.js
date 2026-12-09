// Spelregler enligt Spelbeskrivning v0.1 (Del 02–04). Ren logik, ingen DOM.

export const FARDSATT = {
  gang:    { namn: 'Gång',            kmh: 5,   A: 1,    livskraft: true },
  lopning: { namn: 'Löpning',         kmh: 10,  A: 1,    livskraft: true },
  cykel:   { namn: 'Cykel',           kmh: 18,  A: 1,    livskraft: true },
  osaker:  { namn: 'Osäker aktivitet', kmh: 5,  A: 0.25, livskraft: true },
  bil:     { namn: 'Bil',             kmh: 50,  A: 0,    livskraft: true },
  buss:    { namn: 'Buss',            kmh: 40,  A: 0,    livskraft: true },
  tag:     { namn: 'Tåg',             kmh: 100, A: 0,    livskraft: true },
  bat:     { namn: 'Båt',             kmh: 20,  A: 0,    livskraft: true },
  flyg:    { namn: 'Flyg',            kmh: 600, A: 0,    livskraft: false },
};

export const XP_TABELL = [
  { upp: 6,        a: 8, b: 24, v: 6 },
  { upp: 12,       a: 7, b: 12, v: 12 },
  { upp: Infinity, a: 6, b: 6,  v: 24 },
];

export function xpTabell(kmh) {
  if (!(kmh > 0)) return null;
  return XP_TABELL.find(r => kmh <= r.upp);
}

export const nivaBonus = L => Math.min(0.002 * (L - 1), 0.10);
export const levelKrav = L => Math.round(250 * L ** 0.8);

export function xpForAvsnitt({ kmh, minuter, km, A, skarmAv, level }) {
  const r = xpTabell(kmh);
  if (!r || !(A > 0) || !(minuter > 0)) return 0;
  const S = skarmAv ? 0.25 : 0;
  const bas = r.a * minuter + r.b * Math.min(km, r.v * minuter / 60);
  return bas * A * (1 + S + nivaBonus(level));
}

export function laggTillXp({ level, xp }, tillagg) {
  let L = Number.isFinite(level) && level >= 1 ? Math.floor(level) : 1, x = xp + tillagg, upp = 0;
  while (x >= levelKrav(L)) { x -= levelKrav(L); L++; upp++; }
  return { level: L, xp: x, levelUpp: upp };
}

export function sakerhetslage(kmh) {
  if (kmh <= 1) return 'full';
  if (kmh <= 8) return 'begransad';
  return 'last';
}

const dec = n => (Math.round(n * 10) / 10).toString().replace('.', ',');
const grupp = n => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export function formatYta(m2) {
  if (m2 < 10000) return `${grupp(m2)} m²`;
  if (m2 < 1e6) return `${dec(m2 / 10000)} ha`;
  return `${dec(m2 / 1e6)} km²`;
}

// Rensar ett importerat/sparat tillstånd: okända eller orimliga värden ersätts med standard.
export function rensaTillstand(d, std, karaktarer, maxM) {
  const o = d && typeof d === 'object' ? d : {};
  const tal = (v, min, max, f) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : f);
  const st = o.stat && typeof o.stat === 'object' ? o.stat : {};
  const sp = o.spelare && typeof o.spelare === 'object' ? o.spelare : {};
  const x = tal(sp.x, 0, maxM, null), y = tal(sp.y, 0, maxM, null);
  const hemma = o.hemma && typeof o.hemma === 'object' ? o.hemma : null;
  return {
    level: Number.isInteger(o.level) && o.level >= 1 && o.level <= 100000 ? o.level : std.level,
    xp: tal(o.xp, 0, 1e9, std.xp), livXp: tal(o.livXp, 0, 1e12, std.livXp),
    stat: { totalM: tal(st.totalM, 0, 1e12, 0), fysiskM: tal(st.fysiskM, 0, 1e12, 0), fysiskMin: tal(st.fysiskMin, 0, 1e12, 0) },
    fardsatt: Object.hasOwn(FARDSATT, o.fardsatt) ? o.fardsatt : std.fardsatt,
    hastighet: tal(o.hastighet, 0, 900, std.hastighet),
    tidsfaktor: [1, 10, 60].includes(o.tidsfaktor) ? o.tidsfaktor : std.tidsfaktor,
    karaktar: karaktarer.includes(o.karaktar) ? o.karaktar : null,
    spelare: x !== null && y !== null ? { x, y } : { ...std.spelare },
    boostKlarVid: tal(o.boostKlarVid, 0, 1e15, 0),
    visaRadie: typeof o.visaRadie === 'boolean' ? o.visaRadie : std.visaRadie,
    sparadVid: tal(o.sparadVid, 0, 1e15, Date.now()),
    hemma: hemma && tal(hemma.lat, -90, 90, null) !== null && tal(hemma.lon, -180, 180, null) !== null
      ? { lat: hemma.lat, lon: hemma.lon } : null,
    dagOffsetMs: tal(o.dagOffsetMs, 0, 1e13, 0),
    importerade: Array.isArray(o.importerade)
      ? o.importerade.filter(v => typeof v === 'string' && v.length <= 40).slice(-500) : [],
    senastTickMs: tal(o.senastTickMs, 0, 1e15, Date.now()),
    forrad: rensaForrad(o.forrad, tal),
    oaser: rensaOaser(o.oaser, tal, maxM),
    oasSpritt: tal(o.oasSpritt, 0, 1e12, 0),
  };
}

// Förrådets tillstånd: belopp i m², en kö med ruttindex (rundor i, mellanrum −1−i; högst 200 000).
function rensaForrad(f, tal) {
  const o = f && typeof f === 'object' ? f : {};
  const ok = i => Number.isInteger(i) && i >= -1000000 && i < 1000000;
  // Äldre sparningar hade två köer: rundorna först, sedan mellanrummen (kodade som −1−i).
  const ko = Array.isArray(o.mal) ? o.mal.filter(ok)
    : [...(Array.isArray(o.malRunda) ? o.malRunda.filter(i => ok(i) && i >= 0) : []),
       ...(Array.isArray(o.malGap) ? o.malGap.filter(i => ok(i) && i >= 0).map(i => -1 - i) : [])];
  const sp = o.spenderat && typeof o.spenderat === 'object' ? o.spenderat : {};
  const forrad = tal(o.forrad, 0, 1e12, 0);
  return {
    forrad, attSprida: Math.min(forrad, tal(o.attSprida, 0, 1e12, 0)),
    mal: ko.slice(-200000),
    spenderat: { runda: tal(sp.runda, 0, 1e12, 0), gap: tal(sp.gap, 0, 1e12, 0), fukt: tal(sp.fukt, 0, 1e12, 0) },
  };
}

// Oaser: högst en per km-ruta (första vinner – slår ihop sparningar från tiden med en oas per 300 m),
// nivå 1–5, spridningens belopp i m² med att ≤ ranson. Högst 100 (en per km² i en 10 × 10 km-värld).
function rensaOaser(lista, tal, maxM) {
  if (!Array.isArray(lista)) return [];
  const sett = new Set(), ut = [];
  for (const p of lista) {
    if (!p || typeof p !== 'object') continue;
    const x = tal(p.x, 0, maxM, null), y = tal(p.y, 0, maxM, null);
    if (x === null || y === null) continue;
    const km = `${Math.floor(x / 1000)},${Math.floor(y / 1000)}`;
    if (sett.has(km)) continue;
    sett.add(km);
    const ranson = tal(p.ranson, 0, 1e6, 0);
    ut.push({ x, y, niva: Number.isFinite(p.niva) ? Math.min(5, Math.max(1, Math.round(p.niva))) : 1, senastDag: Math.floor(tal(p.senastDag, 0, 1e6, 0)),
      ranson, takt: tal(p.takt, 0, 1e6, 0), att: Math.min(ranson, tal(p.att, 0, 1e6, 0)) });
    if (ut.length >= 100) break;
  }
  return ut;
}

// Skalstock med fast längd (~100 px): avståndet avrundat till två värdesiffror, så att siffran
// ändras vid varje zoomändring. px räknas från det avrundade avståndet, så stocken stämmer med kartan.
export function skalstock(zoom, malPx = 100) {
  const m = malPx / zoom, steg = 10 ** (Math.floor(Math.log10(m)) - 1), avrundat = Math.round(m / steg) * steg;
  const text = avrundat >= 1000 ? `${String(+(avrundat / 1000).toFixed(1)).replace('.', ',')} km` : `${Math.round(avrundat)} m`;
  return { text, px: Math.round(avrundat * zoom) };
}
