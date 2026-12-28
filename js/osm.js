// Verklig karta: kartrutor från OpenStreetMap ritade under spelet, i samma koordinater
// som importerade promenader (hemma i världens mitt, x österut, y söderut, norr upp).
// Rutorna hämtas bara för det som syns och sparas i ett litet minne. Ingen spellogik.
import { latLonTillVarld, varldTillLatLon } from './gpx.js?v=5';

const RUT_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
const MIN_Z = 3, MAX_Z = 17;   // finare rutor skulle visa OpenStreetMap nästan exakt var spelaren tittar
const MAX_MINNE = 400, MAX_SYNLIGA = 120, FORALDRAR = 4;
const M_PER_RUTPX_Z0 = 156543.034;   // meter per kartrutepixel vid ekvatorn och zoomnivå 0

// Web Mercator: kartrutans kant ↔ longitud/latitud
const rutaTillLon = (x, z) => x / 2 ** z * 360 - 180;
const rutaTillLat = (y, z) => 180 / Math.PI * Math.atan(Math.sinh(Math.PI - 2 * Math.PI * y / 2 ** z));
const lonTillRuta = (lon, z) => (lon + 180) / 360 * 2 ** z;
const latTillRuta = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };

export function skapaKartlager() {
  const minne = new Map();   // "z/x/y" → { img, klar }, äldst först

  function hamta(z, x, y) {
    const k = `${z}/${x}/${y}`; let r = minne.get(k);
    if (r) { minne.delete(k); minne.set(k, r); return r; }   // senast använd sist
    r = { img: new Image(), klar: false };
    r.img.onload = () => { r.klar = true; };
    r.img.src = RUT_URL(z, x, y);
    minne.set(k, r);
    if (minne.size > MAX_MINNE) minne.delete(minne.keys().next().value);
    return r;
  }
  const laddad = (z, x, y) => { const r = minne.get(`${z}/${x}/${y}`); return r && r.klar ? r : null; };

  // Ritar kartan över hela skärmen. ctx ska stå i CSS-pixlar (ingen världstransform).
  function rita(ctx, kam, hemma, mittM, w, h, dpr) {
    const z = Math.max(MIN_Z, Math.min(MAX_Z, Math.round(Math.log2(M_PER_RUTPX_Z0 * Math.cos(hemma.lat * Math.PI / 180) * kam.zoom * dpr))));
    const nv = varldTillLatLon(kam.x - w / 2 / kam.zoom, kam.y - h / 2 / kam.zoom, hemma, mittM);
    const so = varldTillLatLon(kam.x + w / 2 / kam.zoom, kam.y + h / 2 / kam.zoom, hemma, mittM);
    const n = 2 ** z, kl = v => Math.max(0, Math.min(n - 1, Math.floor(v)));
    const x0 = kl(lonTillRuta(nv.lon, z)), x1 = kl(lonTillRuta(so.lon, z));
    const y0 = kl(latTillRuta(nv.lat, z)), y1 = kl(latTillRuta(so.lat, z));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_SYNLIGA) return;
    // Rutans hörn → skärmpixel, avrundat till hel enhetspixel så att grannrutor möts utan glipa
    const skarm = (tx, ty) => {
      const p = latLonTillVarld(rutaTillLat(ty, z), rutaTillLon(tx, z), hemma, mittM);
      return { x: Math.round(((p.x - kam.x) * kam.zoom + w / 2) * dpr) / dpr, y: Math.round(((p.y - kam.y) * kam.zoom + h / 2) * dpr) / dpr };
    };
    ctx.imageSmoothingEnabled = true;
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const a = skarm(tx, ty), b = skarm(tx + 1, ty + 1), r = hamta(z, tx, ty);
      if (r.klar) { ctx.drawImage(r.img, a.x, a.y, b.x - a.x, b.y - a.y); continue; }
      for (let d = 1; d <= FORALDRAR && z - d >= 0; d++) {   // medan rutan laddas: förstora en grövre som redan finns
        const f = laddad(z - d, tx >> d, ty >> d); if (!f) continue;
        const s = 256 >> d;
        ctx.drawImage(f.img, (tx & ((1 << d) - 1)) * s, (ty & ((1 << d) - 1)) * s, s, s, a.x, a.y, b.x - a.x, b.y - a.y);
        break;
      }
    }
  }

  return { rita };
}
