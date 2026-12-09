// Växande oaser: sällsynta platser (högst en per km², minst 500 m isär) som föds där man gått
// på många dagar och växer en nivå per ny dag man passerar dem. Varje nivå ger mer fukt, en klick
// grönska som sprids runt oasen och mer liv på kartan. Ren logik utan DOM.
import { STORLEK, RUTA } from './varld.js';
import { saRuta } from './forrad.js';

export const OPH = {
  besok: 5, kmRuta: 1000, avstandM: 500, naraM: 100, maxNiva: 5,
  klickM2: [5000, 10000, 15000, 20000, 30000], radieM: [100, 137.5, 175, 212.5, 250], fukt: 120,
};
export const LIV = ['Damm', 'Vass och fåglar', 'Blommor och fjärilar', 'Rådjur', 'Liten sjö'];

const mitt = i => { const rx = i % STORLEK; return [rx * RUTA + RUTA / 2, ((i - rx) / STORLEK) * RUTA + RUTA / 2]; };
const kmRuta = (x, y) => `${Math.floor(x / OPH.kmRuta)},${Math.floor(y / OPH.kmRuta)}`;
export const oasRadie = o => OPH.radieM[Math.min(OPH.maxNiva, Math.max(1, o.niva)) - 1];

export function skapaOas(x, y, dag) {
  return { x, y, niva: 1, senastDag: dag, ranson: OPH.klickM2[0], takt: OPH.klickM2[0], att: 0 };
}

// Högst en ny oas per pass: passets ruta med flest besöksdagar (lika: lägst index) bland dem
// som har minst OPH.besok dagar, ligger i en km-ruta utan oas och minst avstandM från alla oaser.
export function nyOas(N, oaser, pass) {
  const upptagna = new Set(oaser.map(o => kmRuta(o.x, o.y)));
  let bast = -1, dag = 0;
  for (const [i, d] of pass) {
    if (d > dag) dag = d;
    if (N.besok[i] < OPH.besok) continue;
    if (bast >= 0 && (N.besok[i] < N.besok[bast] || (N.besok[i] === N.besok[bast] && i > bast))) continue;
    const [x, y] = mitt(i);
    if (upptagna.has(kmRuta(x, y))) continue;
    if (oaser.some(o => Math.hypot(o.x - x, o.y - y) < OPH.avstandM)) continue;
    bast = i;
  }
  if (bast < 0) return null;
  const [x, y] = mitt(bast);
  return skapaOas(x, y, dag);
}

// En nivå per ny kalenderdag (senare än senastDag) då passets rutor låg inom naraM.
// Lägger nivåns klick på ransonen och sprider hela ransonen under nästa dygn.
export function hojNivaer(oaser, pass) {
  const handelser = [];
  for (const o of oaser) {
    if (o.niva >= OPH.maxNiva) continue;
    const dagar = new Set();
    for (const [i, d] of pass) {
      if (d <= o.senastDag) continue;
      const [x, y] = mitt(i);
      if (Math.hypot(x - o.x, y - o.y) < OPH.naraM) dagar.add(d);
    }
    for (const d of [...dagar].sort((a, b) => a - b)) {
      if (o.niva >= OPH.maxNiva) break;
      o.niva++; o.senastDag = d;
      o.ranson += OPH.klickM2[o.niva - 1]; o.takt = o.ranson;
      handelser.push({ oas: o, niva: o.niva });
    }
  }
  return handelser;
}

// fukt = fuktBas + bidrag från alla oaser (radie efter nivå, tak 255). Idempotent.
// Returnerar index vars fukt ändrades.
export function tillampaOaser(varld, oaser) {
  const extra = new Map();
  for (const o of oaser) {
    const R = oasRadie(o);
    const x0 = Math.max(0, Math.floor((o.x - R) / RUTA)), x1 = Math.min(STORLEK - 1, Math.floor((o.x + R) / RUTA));
    const y0 = Math.max(0, Math.floor((o.y - R) / RUTA)), y1 = Math.min(STORLEK - 1, Math.floor((o.y + R) / RUTA));
    for (let ry = y0; ry <= y1; ry++) for (let rx = x0; rx <= x1; rx++) {
      const d = Math.hypot(rx * RUTA + RUTA / 2 - o.x, ry * RUTA + RUTA / 2 - o.y);
      if (d < R) { const i = ry * STORLEK + rx; extra.set(i, (extra.get(i) || 0) + OPH.fukt * (1 - d / R)); }
    }
  }
  const andrade = [];
  for (const [i, e] of extra) {
    const v = Math.min(255, Math.round(varld.fuktBas[i] + e));
    if (varld.fukt[i] !== v) { varld.fukt[i] = v; andrade.push(i); }
  }
  return andrade;
}

// De `antal` icke-gröna rutor som ligger närmast oasen räknat genom grönskan (4-grannar, BFS).
function narmastLediga(N, o, antal) {
  const start = Math.floor(o.y / RUTA) * STORLEK + Math.floor(o.x / RUTA), sett = new Uint8Array(N.stadium.length);
  const ko = [start], ut = [];
  sett[start] = 1;
  for (let k = 0; k < ko.length && ut.length < antal; k++) {
    const i = ko[k];
    if (N.stadium[i] === 0) { ut.push(i); continue; }   // ledig: ta den, gå inte vidare genom den
    const x = i % STORLEK;
    for (const j of [x > 0 ? i - 1 : -1, x < STORLEK - 1 ? i + 1 : -1, i - STORLEK, i + STORLEK]) {
      if (j >= 0 && j < N.stadium.length && !sett[j]) { sett[j] = 1; ko.push(j); }
    }
  }
  return ut;
}

// Sprider oasernas ransoner som gräs: varje oas schemalägger takt × dygn (högst det som återstår)
// och sår hela rutor slumpvis runt sig – tätast nära (avstånd R·u²) och helst på fuktig mark.
// Hittas ingen ledig ruta ligger ransonen kvar till nästa anrop. Returnerar sådda index.
export function spridOaser(N, varld, oaser, dygn, slump = Math.random) {
  const satta = [];
  for (const o of oaser) {
    if (!(o.ranson > 0) || !(dygn > 0)) continue;
    o.att = Math.min(o.ranson, o.att + Math.min(o.ranson - o.att, o.takt * dygn));
    if (o.ranson - o.att < 1) o.att = o.ranson;   // som förrådet: under 1 m² kvar räknas som allt
    let antal = Math.floor(o.att / 100 + 1e-9);
    const R = oasRadie(o);
    const betala = i => { satta.push(i); antal--; o.ranson = Math.max(0, o.ranson - 100); o.att = Math.max(0, o.att - 100); };
    for (let forsok = 20 * antal; antal > 0 && forsok > 0; forsok--) {
      const r = R * slump() ** 2, v = slump() * 2 * Math.PI;
      const x = o.x + r * Math.cos(v), y = o.y + r * Math.sin(v);
      if (x < 0 || y < 0 || x >= STORLEK * RUTA || y >= STORLEK * RUTA) continue;
      const i = Math.floor(y / RUTA) * STORLEK + Math.floor(x / RUTA), [mx, my] = mitt(i);
      if (Math.hypot(mx - o.x, my - o.y) >= R) continue;   // rutans mitt inom zonen, som fukten
      if (N.stadium[i] > 0 || slump() > 0.15 + 0.85 * varld.fukt[i] / 255) continue;
      if (saRuta(N, i)) betala(i);
    }
    // Zonen full (eller otur): oasen växer utåt till närmaste lediga mark, bredden först från mitten.
    if (antal > 0) for (const i of narmastLediga(N, o, antal)) if (saRuta(N, i)) betala(i);
  }
  return satta;
}
