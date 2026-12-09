// Naturlagret ovanpå öknen: växt, puls (efterväxt), besök och stadium per ruta.
// Ren logik utan DOM. Allt är deterministiskt: slump kommer från hash(ruta, salt).
import { RUTA, STORLEK } from './varld.js';

export const NPH = {
  radieBas: 25, radiePerLevel: 1, radieMax: 120,
  rorelseFaktor: 1.5, stillaPerMin: 0.2, stillaTak: 0.9,
  pulsVidBesok: 0.8, halveringDygn: 1, grannBonus: 0.15,
  gransGras: 1, gransBuske: 3, gransTrad: 6, fuktSkala: [1.3, 0.6], slump: 0.15,
  spridChansBas: 0.1, spridChansFukt: 0.35, spridMaxRutor: 3, tradGrannar: 2,
  boostRackvidd: 200, boostRadie: 15, boostStyrka: 2, boostLaddningS: 60,
};

export const STADIER = ['Öken', 'Gräs', 'Buskar och blommor', 'Träd'];
const INGEN = 255;
const PULS_MIN = 1e-4;
const ANTAL = STORLEK * STORLEK;

export function radie(level) {
  const L = Number.isFinite(level) && level >= 1 ? level : 1;
  return Math.min(NPH.radieMax, NPH.radieBas + NPH.radiePerLevel * (L - 1));
}

export function skapaNatur() {
  return {
    vaxt: new Float32Array(ANTAL),
    puls: new Float32Array(ANTAL),
    besok: new Uint8Array(ANTAL),
    dag: new Uint16Array(ANTAL), // senaste besöksdag + 1, 0 = aldrig
    avstand: new Uint8Array(ANTAL).fill(INGEN), // rutor från närmaste besökta ruta
    stadium: new Uint8Array(ANTAL),
    aktiva: new Set(),
  };
}

function hash(i, salt) {
  let h = (i * 374761393 + salt * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function tak(N, i) {
  const b = N.besok[i];
  if (b >= 3) return 3;
  if (b === 2) return 2;
  if (b === 1 || N.avstand[i] <= NPH.spridMaxRutor) return 1;
  return 0;
}

// Antal grannar (8 st) som uppfyller villkoret ok(j).
function grannar(N, i, ok) {
  const x = i % STORLEK, y = (i - x) / STORLEK;
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= STORLEK || ny >= STORLEK) continue;
    if (ok(ny * STORLEK + nx)) n++;
  }
  return n;
}

// Räknar om stadiet; returnerar true om det ändrades. Stadiet sjunker aldrig.
function uppdatera(N, varld, i) {
  const [a, b] = NPH.fuktSkala;
  const skala = (a - b * varld.fukt[i] / 255) * (1 + NPH.slump * (2 * hash(i, 7) - 1));
  const t = N.vaxt[i] / skala;
  let s = t >= NPH.gransTrad ? 3 : t >= NPH.gransBuske ? 2 : t >= NPH.gransGras ? 1 : 0;
  s = Math.min(s, tak(N, i));
  if (s === 3 && grannar(N, i, j => N.stadium[j] >= 2) < NPH.tradGrannar) s = 2;
  if (s > N.stadium[i]) { N.stadium[i] = s; return true; }
  return false;
}

// Besöker alla rutor inom r meter från (x,y); fn(i, k) med k = 1 − d/r.
function inomRadie(x, y, r, fn) {
  const x0 = Math.max(0, Math.floor((x - r) / RUTA)), x1 = Math.min(STORLEK - 1, Math.floor((x + r) / RUTA));
  const y0 = Math.max(0, Math.floor((y - r) / RUTA)), y1 = Math.min(STORLEK - 1, Math.floor((y + r) / RUTA));
  for (let ry = y0; ry <= y1; ry++) for (let rx = x0; rx <= x1; rx++) {
    const d = Math.hypot(rx * RUTA + RUTA / 2 - x, ry * RUTA + RUTA / 2 - y);
    if (d < r) fn(ry * STORLEK + rx, 1 - d / r);
  }
}

function besok(N, i, k, dag) {
  // Bara en senare dag än den senast räknade ger ett nytt besök: en äldre promenad som
  // importeras efteråt kan annars räkna samma dag två gånger.
  if (dag + 1 > N.dag[i]) { N.dag[i] = dag + 1; if (N.besok[i] < 255) N.besok[i]++; }
  N.avstand[i] = 0;
  const p = NPH.pulsVidBesok * k;
  if (p > N.puls[i]) N.puls[i] = p;
  if (N.puls[i] > 0) N.aktiva.add(i);
}

// insamling: valfri Map ruta → dag för alla rutor som räknas som besök (passets rutt för rundor och oaser).
export function passera(N, varld, x, y, level, { flyttatM = 0, minuter = 0, dag = 0, insamling = null } = {}) {
  const r = radie(level), andrade = [];
  inomRadie(x, y, r, (i, k) => {
    if (flyttatM > 0) {
      N.vaxt[i] += k * NPH.rorelseFaktor * flyttatM / r;
      besok(N, i, k, dag);
      if (insamling) insamling.set(i, dag);
    } else if (minuter > 0 && N.vaxt[i] < NPH.stillaTak) {
      N.vaxt[i] = Math.min(NPH.stillaTak, N.vaxt[i] + NPH.stillaPerMin * minuter * k);
    }
    if (uppdatera(N, varld, i)) andrade.push(i);
  });
  return andrade;
}

// Efterväxt: exakt integral av en halverande puls, så stegstorleken spelar ingen roll.
export function vaxa(N, varld, dygn) {
  const andrade = [];
  if (!(dygn > 0)) return andrade;
  const h = NPH.halveringDygn, kvar = Math.pow(0.5, dygn / h), integral = (1 - kvar) * h / Math.LN2;
  for (const i of [...N.aktiva]) {
    // Grannbonus räknar väckta grannar (besökta eller sådda), inte gröna: det är konstant
    // under efterväxten, så ett stort steg och många små ger samma resultat.
    const g = grannar(N, i, j => N.avstand[j] !== INGEN);
    N.vaxt[i] += N.puls[i] * integral * (1 + NPH.grannBonus * g);
    N.puls[i] *= kvar;
    if (N.puls[i] < PULS_MIN) { N.puls[i] = 0; N.aktiva.delete(i); }
    if (uppdatera(N, varld, i)) andrade.push(i);
  }
  return andrade;
}

const GRANN4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// Spridning en gång per speldag: gröna, aktiva rutor sår till grannar (högst spridMaxRutor bort).
export function sprid(N, varld, dag) {
  const andrade = [];
  for (const i of [...N.aktiva]) {
    if (N.stadium[i] < 1 || N.avstand[i] >= NPH.spridMaxRutor) continue;
    const x = i % STORLEK, y = (i - x) / STORLEK;
    for (let k = 0; k < 4; k++) {
      const nx = x + GRANN4[k][0], ny = y + GRANN4[k][1];
      if (nx < 0 || ny < 0 || nx >= STORLEK || ny >= STORLEK) continue;
      const j = ny * STORLEK + nx;
      const chans = NPH.spridChansBas + NPH.spridChansFukt * varld.fukt[j] / 255;
      if (hash(j * 4 + k, dag + 1) >= chans) continue;
      const p = N.puls[i] * 0.5;
      if (N.avstand[i] + 1 < N.avstand[j]) N.avstand[j] = N.avstand[i] + 1;
      if (p >= PULS_MIN && p > N.puls[j]) { N.puls[j] = p; N.aktiva.add(j); }
      if (uppdatera(N, varld, j)) andrade.push(j);
    }
  }
  return andrade;
}

// Boost: räknas som ett besök på avstånd. null om målet ligger utom räckhåll.
export function boost(N, varld, spelare, mal, dag) {
  if (Math.hypot(mal.x - spelare.x, mal.y - spelare.y) > NPH.boostRackvidd) return null;
  const andrade = [];
  inomRadie(mal.x, mal.y, NPH.boostRadie, (i, k) => {
    N.vaxt[i] += k * NPH.boostStyrka;
    besok(N, i, k, dag);
    if (uppdatera(N, varld, i)) andrade.push(i);
  });
  return andrade;
}

export function raknaStadier(N) {
  const n = [0, 0, 0, 0];
  for (let i = 0; i < N.stadium.length; i++) n[N.stadium[i]]++;
  return n;
}

export function gronYtaM2(N) {
  const n = raknaStadier(N);
  return (n[1] + n[2] + n[3]) * RUTA * RUTA;
}
