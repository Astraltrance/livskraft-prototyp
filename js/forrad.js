// Förrådet: promenader ger livskraft som under de följande dygnen sås ut som gräs –
// först i rundornas insida, sedan i mellanrum mellan spår, sist längs fuktig mark.
// Bara förrådet skapar ny yta; rundor, mellanrum och oaser styr var den hamnar.
// Ren logik utan DOM.
import { STORLEK, RUTA } from './varld.js';

export const FPH = {
  forradPerKm: 100000, forradHalvering: 1, rutaM2: 100, malMax: 200000, gapMaxRutor: 6,
  oasBesok: 5, oasAvstandM: 300, oasRadieM: 100, oasFukt: 120, oasMax: 200, fuktBrus: 20,
};

const SADD_AVSTAND = 3; // = NPH.spridMaxRutor: tak gräs och ingen vidare kortspridning

export function skapaForrad() {
  // mal: en kö i passordning (specen 2.1). Rundans rutor som i, mellanrummens som −1−i.
  return { forrad: 0, attSprida: 0, mal: [], spenderat: { runda: 0, gap: 0, fukt: 0 } };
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
  let k = 0;
  while (antal > 0 && k < F.mal.length) {
    const e = F.mal[k++], i = e < 0 ? -1 - e : e;
    if (saRuta(N, i)) betala(i, e < 0 ? 'gap' : 'runda');
  }
  F.mal.splice(0, k);
  if (antal > 0) for (const i of fuktflode(N, varld, antal)) betala(i, 'fukt');
  return satta;
}

function ruttRam(rutt, marginal) {
  let x0 = STORLEK, y0 = STORLEK, x1 = -1, y1 = -1;
  for (const i of rutt) {
    const x = i % STORLEK, y = (i - x) / STORLEK;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  return { x0: Math.max(0, x0 - marginal), y0: Math.max(0, y0 - marginal),
    x1: Math.min(STORLEK - 1, x1 + marginal), y1: Math.min(STORLEK - 1, y1 + marginal) };
}

// Insidan av slutna rundor: rutor i ramen som varken är rutt eller nås från ramens kant.
// Ordnade ytterst först (BFS från rutten inåt).
export function insida(rutt) {
  const ram = ruttRam(rutt, 1);
  if (!ram) return [];
  const B = ram.x1 - ram.x0 + 1, H = ram.y1 - ram.y0 + 1;
  const mask = new Uint8Array(B * H); // 1 = rutt, 2 = ute/besökt
  const ko = new Int32Array(B * H);
  for (const i of rutt) { const x = i % STORLEK, y = (i - x) / STORLEK; mask[(y - ram.y0) * B + (x - ram.x0)] = 1; }
  let in_ = 0, ut = 0;
  const steg = (k, ok) => {
    const x = k % B, y = (k - x) / B;
    if (x > 0) ok(k - 1); if (x < B - 1) ok(k + 1); if (y > 0) ok(k - B); if (y < H - 1) ok(k + B);
  };
  const ute = k => { if (mask[k] === 0) { mask[k] = 2; ko[ut++] = k; } };
  for (let x = 0; x < B; x++) { ute(x); ute((H - 1) * B + x); }
  for (let y = 0; y < H; y++) { ute(y * B); ute(y * B + B - 1); }
  while (in_ < ut) steg(ko[in_++], ute);
  // BFS från rutten in i det som återstår (mask 0).
  in_ = 0; ut = 0;
  for (let k = 0; k < mask.length; k++) if (mask[k] === 1) ko[ut++] = k;
  const resultat = [];
  const inne = k => { if (mask[k] === 0) { mask[k] = 3; ko[ut++] = k; resultat.push((ram.y0 + (k - k % B) / B) * STORLEK + ram.x0 + k % B); } };
  while (in_ < ut) steg(ko[in_++], inne);
  return resultat;
}

const AXLAR = [[1, 0], [0, 1], [1, 1], [1, -1]];

// Smala mellanrum: icke-gröna rutor där grönt finns åt båda hållen längs någon axel
// och glappet totalt är högst gapMaxRutor rutor. Kortast glapp först.
export function mellanrum(N, rutt) {
  const G = FPH.gapMaxRutor, ram = ruttRam(rutt, G);
  if (!ram) return [];
  const gront = (x, y) => x >= 0 && y >= 0 && x < STORLEK && y < STORLEK && N.stadium[y * STORLEK + x] > 0;
  const traff = [];
  for (let y = ram.y0; y <= ram.y1; y++) for (let x = ram.x0; x <= ram.x1; x++) {
    if (N.stadium[y * STORLEK + x] > 0) continue;
    let bast = Infinity;
    for (const [dx, dy] of AXLAR) {
      let a = 0, b = 0;
      for (let s = 1; s <= G && !a; s++) if (gront(x - dx * s, y - dy * s)) a = s;
      if (!a) continue;
      for (let s = 1; s <= G && !b; s++) if (gront(x + dx * s, y + dy * s)) b = s;
      if (b && a + b - 1 <= G && a + b < bast) bast = a + b;
    }
    if (bast < Infinity) traff.push([bast, y * STORLEK + x]);
  }
  traff.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  return traff.map(t => t[1]);
}

// Köar passets insida och sedan dess mellanrum sist i kön. Redan köade rutor köas inte igen.
// Taket malMax tar bort äldst först; är passet ensamt större behålls dess yttersta rutor.
// Returnerar faktiskt köad yta (m²) per kategori.
export function koaPass(N, F, rutt) {
  const koad = new Uint8Array(N.stadium.length);
  for (const e of F.mal) koad[e < 0 ? -1 - e : e] = 1;
  const nya = [];
  let runda = 0;
  for (const i of insida(rutt)) {
    if (nya.length >= FPH.malMax) break;
    if (N.stadium[i] === 0 && !koad[i]) { koad[i] = 1; nya.push(i); runda++; }
  }
  for (const i of mellanrum(N, rutt)) {
    if (nya.length >= FPH.malMax) break;
    if (!koad[i]) { koad[i] = 1; nya.push(-1 - i); }
  }
  const over = F.mal.length + nya.length - FPH.malMax;
  if (over > 0) F.mal.splice(0, over);
  for (const e of nya) F.mal.push(e);   // inte push(...lista): stora rundor spränger stacken
  return { runda: runda * FPH.rutaM2, gap: (nya.length - runda) * FPH.rutaM2 };
}

// Nya oaser: rutor i passet som besökts på minst oasBesok dagar och inte har någon oas
// inom oasAvstandM. Position = rutans mittpunkt i meter.
export function nyaOaser(N, oaser, rutt) {
  const nya = [], alla = oaser.slice();
  const fri = (x, y) => alla.every(o => Math.hypot(o.x - x, o.y - y) >= FPH.oasAvstandM);
  const kandidater = [...rutt].filter(i => N.besok[i] >= FPH.oasBesok).sort((a, b) => N.besok[b] - N.besok[a] || a - b);
  for (const i of kandidater) {
    if (alla.length >= FPH.oasMax) break;
    const rx = i % STORLEK, x = rx * RUTA + RUTA / 2, y = ((i - rx) / STORLEK) * RUTA + RUTA / 2;
    if (fri(x, y)) { const o = { x, y }; nya.push(o); alla.push(o); }
  }
  return nya;
}

// fukt = fuktBas + bidrag från alla oaser (tak 255) inom oasRadieM. Idempotent.
// Returnerar index vars fukt ändrades.
export function tillampaOaser(varld, oaser) {
  const R = FPH.oasRadieM, extra = new Map();
  for (const o of oaser) {
    const x0 = Math.max(0, Math.floor((o.x - R) / RUTA)), x1 = Math.min(STORLEK - 1, Math.floor((o.x + R) / RUTA));
    const y0 = Math.max(0, Math.floor((o.y - R) / RUTA)), y1 = Math.min(STORLEK - 1, Math.floor((o.y + R) / RUTA));
    for (let ry = y0; ry <= y1; ry++) for (let rx = x0; rx <= x1; rx++) {
      const d = Math.hypot(rx * RUTA + RUTA / 2 - o.x, ry * RUTA + RUTA / 2 - o.y);
      if (d < R) { const i = ry * STORLEK + rx; extra.set(i, (extra.get(i) || 0) + FPH.oasFukt * (1 - d / R)); }
    }
  }
  const andrade = [];
  for (const [i, e] of extra) {
    const v = Math.min(255, Math.round(varld.fuktBas[i] + e));
    if (varld.fukt[i] !== v) { varld.fukt[i] = v; andrade.push(i); }
  }
  return andrade;
}
