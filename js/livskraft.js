// Livskraft och naturutveckling. ALLA värden här är platshållare (designområde 06, 07, 09).
import { RUTA, STORLEK } from './varld.js';

export const PH = {
  radieBas: 25, radiePerLevel: 1, radieMax: 120,
  rorelseFaktor: 1.5, stillaPerMin: 0.2, stillaTak: 0.9,   // under vaktGrans: vila ensam väcker aldrig
  vaktGrans: 1, levandeGrans: 5, tillvaxtPerTimme: 0.05, vitMax: 10,
  boostRackvidd: 200, boostRadie: 15, boostStyrka: 2, boostLaddningS: 60,
};

export const radie = level => Math.min(PH.radieBas + PH.radiePerLevel * (level - 1), PH.radieMax);

export const stadium = vit => (vit >= PH.levandeGrans ? 2 : vit >= PH.vaktGrans ? 1 : 0);

// Anropar f(index, intensitet 0..1) för varje ruta vars mittpunkt ligger inom r meter från (x,y).
function inomRadie(x, y, r, f) {
  const x0 = Math.max(0, Math.floor((x - r) / RUTA)), x1 = Math.min(STORLEK - 1, Math.floor((x + r) / RUTA));
  const y0 = Math.max(0, Math.floor((y - r) / RUTA)), y1 = Math.min(STORLEK - 1, Math.floor((y + r) / RUTA));
  for (let ry = y0; ry <= y1; ry++) for (let rx = x0; rx <= x1; rx++) {
    const d = Math.hypot(rx * RUTA + RUTA / 2 - x, ry * RUTA + RUTA / 2 - y);
    if (d < r) f(ry * STORLEK + rx, 1 - d / r);
  }
}

export function tillampa(varld, x, y, level, { flyttatM, minuter }) {
  const r = radie(level), vit = varld.vit, andrade = [];
  inomRadie(x, y, r, (i, k) => {
    const fore = vit[i];
    if (flyttatM > 0) vit[i] = Math.min(PH.vitMax, fore + k * PH.rorelseFaktor * flyttatM / r);
    else vit[i] = Math.min(fore + k * PH.stillaPerMin * minuter, Math.max(fore, PH.stillaTak));
    if (stadium(vit[i]) !== stadium(fore) || Math.floor(vit[i] * 4) !== Math.floor(fore * 4)) andrade.push(i);
  });
  return andrade;
}

export function vaxa(varld, minuter) {
  const vit = varld.vit, steg = PH.tillvaxtPerTimme * minuter / 60, andrade = [];
  for (let i = 0; i < vit.length; i++) {
    const fore = vit[i];
    if (fore < PH.vaktGrans || fore >= PH.vitMax) continue;
    vit[i] = Math.min(PH.vitMax, fore + steg);
    if (Math.floor(vit[i] * 4) !== Math.floor(fore * 4)) andrade.push(i);
  }
  return andrade;
}

export function boost(varld, spelare, mal, level) {
  if (Math.hypot(mal.x - spelare.x, mal.y - spelare.y) > PH.boostRackvidd) return null;
  const vit = varld.vit, andrade = [];
  inomRadie(mal.x, mal.y, PH.boostRadie, (i, k) => {
    vit[i] = Math.min(PH.vitMax, vit[i] + k * PH.boostStyrka);
    andrade.push(i);
  });
  return andrade;
}

export function gronYtaM2(varld) {
  let n = 0;
  for (const v of varld.vit) if (v >= PH.vaktGrans) n++;
  return n * RUTA * RUTA;
}
