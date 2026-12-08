// Kartrendering på canvas. Offscreen-bild 200×200 (1 px per ruta) + dekor vid inzoomning.
import { MARK, STORLEK, RUTA } from './varld.js';
import { stadium, PH } from './livskraft.js';

// Färger per marktyp: [vilande, väckt, levande]
const F = [];
F[MARK.VAG]  = [[118, 118, 122], [134, 130, 116], [112, 132, 96]];
F[MARK.STIG] = [[168, 168, 168], [184, 166, 126], [160, 172, 104]];
F[MARK.HUS]  = [[96, 96, 100], [156, 128, 112], [104, 146, 96]];
F[MARK.SJO]  = [[138, 142, 148], [72, 140, 186], [40, 122, 182]];
F[MARK.A]    = [[150, 152, 158], [84, 152, 198], [52, 138, 194]];
F[MARK.SKOG] = [[104, 104, 104], [72, 126, 72], [34, 102, 50]];
F[MARK.PARK] = [[150, 150, 150], [132, 182, 112], [92, 172, 82]];
F[MARK.FALT] = [[176, 176, 176], [212, 198, 124], [196, 204, 96]];
F[MARK.BERG] = [[128, 128, 128], [146, 140, 124], [124, 144, 104]];
F[MARK.ANG]  = [[164, 164, 164], [162, 196, 122], [122, 192, 92]];

export function hash(i) {
  let x = Math.imul(i ^ 0x9e3779b9, 2654435761) >>> 0;
  x ^= x >>> 13; x = Math.imul(x, 1274126177) >>> 0; x ^= x >>> 16;
  return x / 4294967296;
}
const lerp = (a, b, t) => a + (b - a) * t;
const blanda = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

export function farg(typ, vit, i) {
  const f = F[typ];
  let c = vit < PH.vaktGrans
    ? blanda(f[0], f[1], (vit / PH.vaktGrans) ** 2 * 0.35)       // svag förvarning
    : blanda(f[1], f[2], Math.min(1, (vit - PH.vaktGrans) / (PH.levandeGrans - PH.vaktGrans)));
  const n = (hash(i) - 0.5) * 12;
  return c.map(v => Math.max(0, Math.min(255, Math.round(v + n))));
}

export const KARAKTARER = {
  angelK:     { namn: 'Ängel (kvinna)',     kropp: '#f7f3ff', har: '#d9a441', vingar: true },
  angelM:     { namn: 'Ängel (man)',        kropp: '#eef5ff', har: '#6b4a2b', vingar: true },
  vandrare:   { namn: 'Fåraherde/vandrare', kropp: '#8c6b4f', har: '#3b2a1c', stav: true },
  upptackare: { namn: 'Upptäcktsresande',   kropp: '#c9a66b', har: '#5a3d22', hatt: true },
  biolog:     { namn: 'Biolog',             kropp: '#5c8d6e', har: '#2b2b2b', lupp: true },
};

// Ritar figuren centrerad i (0,0), höjd ca 30 px × skala.
export function ritaFigur(ctx, id, skala = 1, glod = true) {
  const k = KARAKTARER[id] || KARAKTARER.vandrare;
  ctx.save(); ctx.scale(skala, skala);
  if (glod) {
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
    g.addColorStop(0, 'rgba(160,240,170,.75)'); g.addColorStop(1, 'rgba(160,240,170,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 24, 0, 7); ctx.fill();
  }
  ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(20,30,24,.85)';
  if (k.vingar) {
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 8, -1, 7, 4, s * 0.6, 0, 7); ctx.fill(); ctx.stroke(); }
  }
  ctx.fillStyle = k.kropp;
  ctx.beginPath(); ctx.moveTo(-7, 12); ctx.lineTo(7, 12); ctx.lineTo(3, -4); ctx.lineTo(-3, -4); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#f1c9a5'; ctx.beginPath(); ctx.arc(0, -8, 4.5, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = k.har; ctx.beginPath(); ctx.arc(0, -9.5, 4.5, Math.PI, 0); ctx.fill();
  if (k.stav) { ctx.strokeStyle = '#5a3d22'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(9, 13); ctx.lineTo(9, -10); ctx.arc(7, -10, 2, 0, Math.PI, true); ctx.stroke(); }
  if (k.hatt) { ctx.fillStyle = '#7a5a34'; ctx.fillRect(-7, -12.5, 14, 2); ctx.fillRect(-4, -16, 8, 4); }
  if (k.lupp) { ctx.strokeStyle = '#333'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(9, 2, 3, 0, 7); ctx.moveTo(7, 4.5); ctx.lineTo(4, 8); ctx.stroke(); }
  ctx.restore();
}

export function skapaKamera() { return { x: 1000, y: 1000, zoom: 1.6, vinkel: 0, folj: true }; }

export function skapaRitare(canvas, varld) {
  const ctx = canvas.getContext('2d');
  const off = document.createElement('canvas'); off.width = off.height = STORLEK;
  const octx = off.getContext('2d'), img = octx.createImageData(STORLEK, STORLEK);
  let smutsig = true;

  function uppdateraRuta(i) {
    const c = farg(varld.typ[i], varld.vit[i], i), o = i * 4;
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
    smutsig = true;
  }
  function uppdateraAlla() { for (let i = 0; i < STORLEK * STORLEK; i++) uppdateraRuta(i); }
  uppdateraAlla();

  function skarmTillVarld(px, py, kam) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const dx = (px - w / 2) / kam.zoom, dy = (py - h / 2) / kam.zoom;
    const c = Math.cos(-kam.vinkel), s = Math.sin(-kam.vinkel);
    return { x: kam.x + dx * c - dy * s, y: kam.y + dx * s + dy * c };
  }

  function dekor(kam, w, h) {
    const hornen = [[0, 0], [w, 0], [0, h], [w, h]].map(([a, b]) => skarmTillVarld(a, b, kam));
    const xs = hornen.map(p => p.x), ys = hornen.map(p => p.y);
    const x0 = Math.max(0, Math.floor(Math.min(...xs) / RUTA)), x1 = Math.min(STORLEK - 1, Math.floor(Math.max(...xs) / RUTA));
    const y0 = Math.max(0, Math.floor(Math.min(...ys) / RUTA)), y1 = Math.min(STORLEK - 1, Math.floor(Math.max(...ys) / RUTA));
    ctx.lineWidth = 0.5;
    for (let ry = y0; ry <= y1; ry++) for (let rx = x0; rx <= x1; rx++) {
      const i = ry * STORLEK + rx, t = varld.typ[i], st = stadium(varld.vit[i]);
      const x = rx * RUTA, y = ry * RUTA, h1 = hash(i + 7), h2 = hash(i + 99991);
      switch (t) {
        case MARK.SKOG: {
          const n = st === 2 ? 3 : 2;
          for (let k = 0; k < n; k++) {
            const cx = x + 2 + hash(i * 3 + k) * 6, cy = y + 2 + hash(i * 5 + k) * 6, r = st === 0 ? 2.2 : st === 1 ? 2.7 : 3.4;
            ctx.fillStyle = st === 0 ? '#8d8d8d' : st === 1 ? '#5f9b5a' : '#2f7d3c';
            ctx.strokeStyle = st === 0 ? '#6e6e6e' : '#1f5a2a';
            ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); ctx.stroke();
          }
          break;
        }
        case MARK.PARK:
          if (h1 < 0.3) { ctx.fillStyle = st === 0 ? '#9a9a9a' : '#4f9a4c'; ctx.beginPath(); ctx.arc(x + 5, y + 5, st === 2 ? 3.4 : 2.6, 0, 7); ctx.fill(); }
          if (st === 2 && h2 < 0.5) blommor(x, y, i);
          break;
        case MARK.HUS:
          ctx.fillStyle = st === 0 ? '#7c7c82' : st === 1 ? '#b17b63' : '#5f9a5a';
          ctx.fillRect(x + 1.2, y + 1.2, 7.6, 7.6);
          ctx.strokeStyle = st === 0 ? '#5d5d62' : '#5a3d2e'; ctx.strokeRect(x + 1.2, y + 1.2, 7.6, 7.6);
          ctx.beginPath(); ctx.moveTo(x + 1.2, y + 5); ctx.lineTo(x + 8.8, y + 5); ctx.stroke();
          if (st >= 1) { ctx.fillStyle = '#3f8a46'; ctx.fillRect(x + 1.2, y + 7, 1.4, 1.8); ctx.fillRect(x + 7.4, y + 6, 1.4, 2.8); }
          break;
        case MARK.ANG: case MARK.STIG:
          if (st === 2) blommor(x, y, i); else if (st === 1 && h1 < 0.6) gras(x, y, i);
          break;
        case MARK.FALT:
          ctx.strokeStyle = st === 0 ? 'rgba(120,120,120,.5)' : 'rgba(140,120,60,.5)';
          ctx.beginPath(); for (let k = 2; k < 10; k += 3) { ctx.moveTo(x, y + k); ctx.lineTo(x + 10, y + k); } ctx.stroke();
          if (st === 2 && h1 < 0.35) blommor(x, y, i);
          break;
        case MARK.SJO: case MARK.A:
          if (h1 < 0.25) { ctx.strokeStyle = st === 0 ? 'rgba(200,200,200,.6)' : 'rgba(220,240,255,.7)'; ctx.beginPath(); ctx.moveTo(x + 2, y + 5); ctx.quadraticCurveTo(x + 5, y + 3.5, x + 8, y + 5); ctx.stroke(); }
          if (st === 2 && h2 < 0.15) { ctx.fillStyle = '#4c9a4a'; ctx.beginPath(); ctx.arc(x + 5, y + 6, 1.6, 0.4, 6); ctx.lineTo(x + 5, y + 6); ctx.fill(); }
          break;
        case MARK.BERG:
          if (h1 < 0.3) { ctx.fillStyle = st === 0 ? '#8f8f8f' : '#9b9180'; ctx.beginPath(); ctx.moveTo(x + 2, y + 8); ctx.lineTo(x + 5, y + 2); ctx.lineTo(x + 8, y + 8); ctx.fill(); }
          if (st === 2 && h2 < 0.3) { ctx.fillStyle = '#4f8a4a'; ctx.beginPath(); ctx.arc(x + 7, y + 8, 1.4, 0, 7); ctx.fill(); }
          break;
        case MARK.VAG:
          if (st >= 1 && h1 < (st === 2 ? 0.8 : 0.4)) { ctx.fillStyle = 'rgba(80,130,70,.7)'; ctx.beginPath(); ctx.arc(x + 1 + h2 * 8, y + 1 + h1 * 8, 0.9, 0, 7); ctx.arc(x + 1 + h1 * 8, y + 1 + h2 * 8, 0.7, 0, 7); ctx.fill(); }
          break;
      }
    }
  }
  const BLOMFARG = ['#f5d142', '#e86a92', '#ffffff', '#9b7be0', '#f08a3c'];
  function blommor(x, y, i) {
    for (let k = 0; k < 3; k++) {
      ctx.fillStyle = BLOMFARG[Math.floor(hash(i * 11 + k) * BLOMFARG.length)];
      ctx.beginPath(); ctx.arc(x + 1 + hash(i * 13 + k) * 8, y + 1 + hash(i * 17 + k) * 8, 0.8, 0, 7); ctx.fill();
    }
  }
  function gras(x, y, i) {
    ctx.strokeStyle = 'rgba(70,120,60,.7)'; ctx.beginPath();
    for (let k = 0; k < 2; k++) { const gx = x + 2 + hash(i * 19 + k) * 6, gy = y + 3 + hash(i * 23 + k) * 5; ctx.moveTo(gx - 1, gy); ctx.lineTo(gx, gy - 2); ctx.lineTo(gx + 1, gy); }
    ctx.stroke();
  }

  function rita(kam, spelare, opt) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    if (smutsig) { octx.putImageData(img, 0, 0); smutsig = false; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#2a2f2c'; ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2); ctx.rotate(kam.vinkel); ctx.scale(kam.zoom, kam.zoom); ctx.translate(-kam.x, -kam.y);
    ctx.imageSmoothingEnabled = kam.zoom < 1.2;
    ctx.drawImage(off, 0, 0, STORLEK * RUTA, STORLEK * RUTA);
    if (kam.zoom >= 1.2) dekor(kam, w, h);
    if (opt.visaRadie) {
      ctx.strokeStyle = 'rgba(150,240,160,.9)'; ctx.lineWidth = 1.5 / kam.zoom; ctx.setLineDash([6 / kam.zoom, 4 / kam.zoom]);
      ctx.beginPath(); ctx.arc(spelare.x, spelare.y, opt.radieM, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    }
    if (opt.boostLage) {
      ctx.fillStyle = 'rgba(233,185,73,.12)'; ctx.strokeStyle = 'rgba(233,185,73,.95)'; ctx.lineWidth = 2 / kam.zoom;
      ctx.beginPath(); ctx.arc(spelare.x, spelare.y, PH.boostRackvidd, 0, 7); ctx.fill(); ctx.stroke();
    }
    if (opt.boostEffekt) {
      const e = opt.boostEffekt; ctx.strokeStyle = `rgba(255,230,120,${e.alfa})`; ctx.lineWidth = 3 / kam.zoom;
      ctx.beginPath(); ctx.arc(e.x, e.y, PH.boostRadie * (2 - e.alfa), 0, 7); ctx.stroke();
    }
    ctx.save(); ctx.translate(spelare.x, spelare.y); ctx.rotate(-kam.vinkel); ctx.scale(1 / kam.zoom, 1 / kam.zoom);
    ritaFigur(ctx, opt.karaktar, 1.15); ctx.restore();
  }

  return { rita, uppdateraRuta, uppdateraAlla, skarmTillVarld };
}
