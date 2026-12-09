// Förrådet: promenader ger livskraft som under de följande dygnen sås ut som gräs –
// först i rundornas insida, sedan i mellanrum mellan spår, sist längs fuktig mark.
// Bara förrådet skapar ny yta; rundor, mellanrum och oaser styr var den hamnar.
// Ren logik utan DOM.
import { STORLEK } from './varld.js';

export const FPH = {
  forradPerKm: 100000, forradHalvering: 1, rutaM2: 100, malMax: 200000, gapMaxRutor: 6,
  oasBesok: 5, oasAvstandM: 300, oasRadieM: 100, oasFukt: 120, oasMax: 200, fuktBrus: 20,
};

const SADD_AVSTAND = 3; // = NPH.spridMaxRutor: tak gräs och ingen vidare kortspridning

export function skapaForrad() {
  return { forrad: 0, attSprida: 0, malRunda: [], malGap: [], spenderat: { runda: 0, gap: 0, fukt: 0 } };
}

export function tjana(F, km, A) {
  if (!(km > 0) || !(A > 0)) return 0;
  const m2 = km * A * FPH.forradPerKm;
  F.forrad += m2;
  return m2;
}

// Sår en ruta som gräs. Ingen puls, inget besök, inte aktiv. false om den redan är grön.
export function saRuta(N, i) {
  if (N.stadium[i] > 0) return false;
  N.stadium[i] = 1;
  if (N.vaxt[i] < 1) N.vaxt[i] = 1;
  if (N.avstand[i] > SADD_AVSTAND) N.avstand[i] = SADD_AVSTAND;
  return true;
}

function hash(i) {
  let h = Math.imul(i ^ 0x5bd1e995, 2654435761);
  h ^= h >>> 15; h = Math.imul(h, 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Max-heap över (poäng, ruta) i två parallella arrayer.
function skapaHeap() {
  const p = [], v = [];
  return {
    get storlek() { return v.length; },
    lagg(poang, i) {
      let k = v.length; p.push(poang); v.push(i);
      while (k > 0) { const f = (k - 1) >> 1; if (p[f] >= p[k]) break; [p[f], p[k]] = [p[k], p[f]]; [v[f], v[k]] = [v[k], v[f]]; k = f; }
    },
    ta() {
      const ut = v[0], sp = p.pop(), sv = v.pop();
      if (v.length) {
        p[0] = sp; v[0] = sv; let k = 0;
        for (;;) {
          const a = 2 * k + 1, b = a + 1; let m = k;
          if (a < v.length && p[a] > p[m]) m = a;
          if (b < v.length && p[b] > p[m]) m = b;
          if (m === k) break;
          [p[m], p[k]] = [p[k], p[m]]; [v[m], v[k]] = [v[k], v[m]]; k = m;
        }
      }
      return ut;
    },
  };
}

function grannar4(i, fn) {
  const x = i % STORLEK, y = (i - x) / STORLEK;
  if (x > 0) fn(i - 1); if (x < STORLEK - 1) fn(i + 1);
  if (y > 0) fn(i - STORLEK); if (y < STORLEK - 1) fn(i + STORLEK);
}

// Fuktflödet: de icke-gröna rutor som gränsar till grönt, fuktigast först.
function fuktflode(N, varld, antal) {
  const poang = i => varld.fukt[i] + (hash(i) - 0.5) * 2 * FPH.fuktBrus;
  const iHeap = new Uint8Array(N.stadium.length), heap = skapaHeap();
  const kandidat = j => { if (!iHeap[j] && N.stadium[j] === 0) { iHeap[j] = 1; heap.lagg(poang(j), j); } };
  for (let i = 0; i < N.stadium.length; i++) if (N.stadium[i] > 0) grannar4(i, kandidat);
  const satta = [];
  while (satta.length < antal && heap.storlek) {
    const i = heap.ta();
    if (saRuta(N, i)) { satta.push(i); grannar4(i, kandidat); }
  }
  return satta;
}

// Lägger andelen 1 − 0,5^(dygn/halv) av det ännu ej schemalagda förrådet på attSprida,
// och sår sedan så många hela rutor som attSprida räcker till.
export function spendera(N, varld, F, dygn) {
  if (dygn > 0) {
    const andel = 1 - Math.pow(0.5, dygn / FPH.forradHalvering);
    F.attSprida += (F.forrad - F.attSprida) * andel;
    // Halveringen når aldrig noll: under 1 m² kvar att schemalägga räknas som allt.
    if (F.attSprida > F.forrad || F.forrad - F.attSprida < 1) F.attSprida = F.forrad;
  }
  let antal = Math.floor(F.attSprida / FPH.rutaM2 + 1e-9);
  const satta = [];
  const betala = (i, kat) => {
    satta.push(i); antal--;
    F.forrad = Math.max(0, F.forrad - FPH.rutaM2); F.attSprida = Math.max(0, F.attSprida - FPH.rutaM2);
    F.spenderat[kat] += FPH.rutaM2;
  };
  for (const [ko, kat] of [[F.malRunda, 'runda'], [F.malGap, 'gap']]) {
    let k = 0;
    while (antal > 0 && k < ko.length) { const i = ko[k++]; if (saRuta(N, i)) betala(i, kat); }
    ko.splice(0, k);
  }
  if (antal > 0) for (const i of fuktflode(N, varld, antal)) betala(i, 'fukt');
  return satta;
}
