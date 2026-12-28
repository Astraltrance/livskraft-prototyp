// Kartrendering på canvas: offscreen-bild 1000×1000 (1 px per 10 m-ruta) med öken och
// växtlighet, plus handritad dekor vid inzoomning. Kartläget väljer vad som ligger underst:
// spel (öknen), verklig (OpenStreetMap) eller blandat (OpenStreetMap med grönskan ovanpå).
import { MARK, STORLEK, RUTA, MITT } from './varld.js';
import { NPH } from './natur.js';
import { skapaKartlager } from './osm.js?v=2';

// Ökenfärger per marktyp.
const MARKFARG = [];
MARKFARG[MARK.SAND]  = [224, 198, 150];
MARKFARG[MARK.DYN]   = [236, 208, 152];
MARKFARG[MARK.STEN]  = [178, 154, 124];
MARKFARG[MARK.PLATA] = [166, 116, 84];
MARKFARG[MARK.FARA]  = [196, 172, 134];
MARKFARG[MARK.SALT]  = [238, 234, 222];
// Växtlighet per stadium: [färg, täckning]
const VAXTFARG = [null, [[152, 192, 92], 0.55], [[104, 150, 68], 0.75], [[52, 108, 50], 0.85]];

export function hash(i) {
  let x = Math.imul(i ^ 0x9e3779b9, 2654435761) >>> 0;
  x ^= x >>> 13; x = Math.imul(x, 1274126177) >>> 0; x ^= x >>> 16;
  return x / 4294967296;
}
const lerp = (a, b, t) => a + (b - a) * t;
const blanda = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

// Färg för en ruta: marken, lite mörkare där det är fuktigt, med växtligheten ovanpå.
export function farg(typ, fukt, st, besokt, i) {
  let c = MARKFARG[typ] || MARKFARG[MARK.SAND];
  c = c.map(v => v * (1 - 0.14 * fukt / 255));
  if (st > 0) c = blanda(c, VAXTFARG[st][0], VAXTFARG[st][1] * (0.9 + 0.2 * hash(i + 3)));
  else if (besokt) c = blanda(c, [196, 190, 120], 0.18); // spår av en promenad som inte grönskat än
  const n = (hash(i) - 0.5) * 10;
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

// ---------- Oaser: damm som växer till sjö, och liv per nivå ----------
const DAMM_M = [15, 20, 26, 34, 45];
function ritaOas(c, o, zoom, tid) {
  const n = o.niva, r = DAMM_M[n - 1], s = (o.x * 7 + o.y * 13) % 1000;   // s: fast fas per oas
  if (zoom < 1.2) {   // utzoomat: symbol med nivån
    const p = 1 / zoom, rr = Math.max(r, 9 * p);
    c.fillStyle = 'rgba(70,140,200,.95)'; c.strokeStyle = '#fff'; c.lineWidth = 2 * p;
    c.beginPath(); c.arc(o.x, o.y, rr, 0, 7); c.fill(); c.stroke();
    c.fillStyle = '#fff'; c.font = `bold ${11 * p}px system-ui`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(n), o.x, o.y + 0.5 * p);
    return;
  }
  if (n >= 2) {   // vass runt kanten
    c.strokeStyle = 'rgba(70,110,40,.9)'; c.lineWidth = 1.2;
    const antal = 14 + 4 * n;
    for (let k = 0; k < antal; k++) {
      const v = (k / antal) * 6.283 + s, x = o.x + Math.cos(v) * r * 1.05, y = o.y + Math.sin(v) * r * 0.75;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.sin(tid / 900 + k) * 1.2, y - 5 - (k % 3)); c.stroke();
    }
  }
  c.fillStyle = 'rgba(70,140,200,.92)'; c.strokeStyle = 'rgba(40,90,60,.8)'; c.lineWidth = 2;
  c.beginPath(); c.ellipse(o.x, o.y, r, r * 0.72, 0.3, 0, 7); c.fill(); c.stroke();
  c.fillStyle = 'rgba(220,240,255,.55)'; c.beginPath(); c.ellipse(o.x - r * 0.3, o.y - r * 0.2, r * 0.4, r * 0.15, 0.3, 0, 7); c.fill();
  if (n >= 3) {   // blommor och fjärilar
    const farger = ['#e8a33d', '#d9668f', '#f2e15c', '#ffffff'];
    for (let k = 0; k < 12; k++) {
      const v = k * 2.4 + s, d = r * (1.25 + (k % 4) * 0.18);
      c.fillStyle = farger[k % 4]; c.beginPath(); c.arc(o.x + Math.cos(v) * d, o.y + Math.sin(v) * d * 0.8, 1.6, 0, 7); c.fill();
    }
    for (let k = 0; k < 2; k++) {
      const t = tid / 1000 + k * 3 + s, x = o.x + Math.cos(t * 0.7) * r * 1.4, y = o.y + Math.sin(t * 1.1) * r * 1.1;
      const vinge = 2.2 * Math.abs(Math.sin(t * 9));
      c.fillStyle = k ? '#f0c419' : '#e86fa5';
      c.beginPath(); c.ellipse(x - vinge / 2, y, vinge, 1.6, 0, 0, 7); c.ellipse(x + vinge / 2, y, vinge, 1.6, 0, 0, 7); c.fill();
    }
  }
  if (n >= 4) {   // rådjur som betar och går långsamt fram och tillbaka
    const t = tid / 6000 + s, x = o.x + r * 1.5 + Math.sin(t) * r * 0.6, y = o.y + r * 0.6;
    c.save(); c.translate(x, y); if (Math.cos(t) < 0) c.scale(-1, 1);
    c.font = '14px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('🦌', 0, 0); c.restore();
  }
  if (n >= 2) {   // fåglar som cirklar
    c.strokeStyle = 'rgba(40,40,40,.85)'; c.lineWidth = 1.3;
    for (let k = 0; k < 3; k++) {
      const v = tid / 2500 + k * 2.1 + s, x = o.x + Math.cos(v) * r * 1.8, y = o.y + Math.sin(v) * r * 1.3 - 10, f = 2 * Math.sin(tid / 150 + k);
      c.beginPath(); c.moveTo(x - 4, y - f); c.lineTo(x, y); c.lineTo(x + 4, y - f); c.stroke();
    }
  }
}

export function skapaKamera() { return { x: MITT, y: MITT, zoom: 1.6, folj: true }; }

export function skapaRitare(canvas, varld, N) {
  const ctx = canvas.getContext('2d');
  const off = document.createElement('canvas'); off.width = off.height = STORLEK;
  const octx = off.getContext('2d'), img = octx.createImageData(STORLEK, STORLEK);
  // Bara växtligheten med fulla färger, genomskinlig där inget växer: läggs över den verkliga
  // kartan i blandat läge, och spelaren styr hur tydlig den är med ett reglage
  const gron = document.createElement('canvas'); gron.width = gron.height = STORLEK;
  const gctx = gron.getContext('2d'), gimg = gctx.createImageData(STORLEK, STORLEK);
  const osm = skapaKartlager();
  let smutsig = true;

  function uppdateraRuta(i) {
    const st = N.stadium[i], c = farg(varld.typ[i], varld.fukt[i], st, N.besok[i] > 0, i), o = i * 4;
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
    if (st > 0) { const v = VAXTFARG[st][0]; gimg.data[o] = v[0]; gimg.data[o + 1] = v[1]; gimg.data[o + 2] = v[2]; gimg.data[o + 3] = 255; }
    else gimg.data[o + 3] = 0;
    smutsig = true;
  }
  function uppdateraAlla() { for (let i = 0; i < STORLEK * STORLEK; i++) uppdateraRuta(i); }
  uppdateraAlla();

  function skarmTillVarld(px, py, kam) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const dx = (px - w / 2) / kam.zoom, dy = (py - h / 2) / kam.zoom;
    return { x: kam.x + dx, y: kam.y + dy };
  }

  const BLOMFARG = ['#f5d142', '#e86a92', '#ffffff', '#9b7be0'];
  function blommor(x, y, i) {
    for (let k = 0; k < 3; k++) {
      ctx.fillStyle = BLOMFARG[Math.floor(hash(i * 11 + k) * BLOMFARG.length)];
      ctx.beginPath(); ctx.arc(x + 1 + hash(i * 13 + k) * 8, y + 1 + hash(i * 17 + k) * 8, 0.8, 0, 7); ctx.fill();
    }
  }
  function gras(x, y, i) {
    ctx.strokeStyle = 'rgba(70,120,50,.75)'; ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const gx = x + 1.5 + hash(i * 19 + k) * 7, gy = y + 3 + hash(i * 23 + k) * 6;
      ctx.moveTo(gx - 1, gy); ctx.lineTo(gx - 0.3, gy - 2.2); ctx.moveTo(gx, gy); ctx.lineTo(gx + 0.8, gy - 2);
    }
    ctx.stroke();
  }
  function buske(x, y, i) {
    const cx = x + 3 + hash(i * 29) * 4, cy = y + 3 + hash(i * 31) * 4;
    ctx.fillStyle = '#4f7f3a'; ctx.strokeStyle = '#335a26';
    ctx.beginPath(); ctx.arc(cx, cy, 2.4, 0, 7); ctx.arc(cx + 1.8, cy + 0.8, 1.8, 0, 7); ctx.fill(); ctx.stroke();
    blommor(x, y, i);
  }
  function trad(x, y, i) {
    const cx = x + 4 + hash(i * 37) * 2, cy = y + 4 + hash(i * 41) * 2;
    ctx.fillStyle = 'rgba(40,40,20,.25)'; ctx.beginPath(); ctx.ellipse(cx + 1.5, cy + 2, 4.5, 2, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#5b3e24'; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(cx, cy + 2); ctx.lineTo(cx, cy - 1); ctx.stroke();
    ctx.lineWidth = 0.5; ctx.fillStyle = '#2f6a2e'; ctx.strokeStyle = '#1e4a20';
    ctx.beginPath(); ctx.ellipse(cx, cy - 2, 4.6, 2.2, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(140,200,110,.35)'; ctx.beginPath(); ctx.ellipse(cx - 1, cy - 2.8, 2.4, 0.9, 0, 0, 7); ctx.fill();
  }

  function dekor(kam, w, h, baraVaxt = false) {
    const hornen = [[0, 0], [w, 0], [0, h], [w, h]].map(([a, b]) => skarmTillVarld(a, b, kam));
    const xs = hornen.map(p => p.x), ys = hornen.map(p => p.y);
    const x0 = Math.max(0, Math.floor(Math.min(...xs) / RUTA)), x1 = Math.min(STORLEK - 1, Math.floor(Math.max(...xs) / RUTA));
    const y0 = Math.max(0, Math.floor(Math.min(...ys) / RUTA)), y1 = Math.min(STORLEK - 1, Math.floor(Math.max(...ys) / RUTA));
    ctx.lineWidth = 0.5;
    for (let ry = y0; ry <= y1; ry++) for (let rx = x0; rx <= x1; rx++) {
      const i = ry * STORLEK + rx, t = varld.typ[i], st = N.stadium[i];
      const x = rx * RUTA, y = ry * RUTA, h1 = hash(i + 7), h2 = hash(i + 99991);
      if (st <= 1 && !baraVaxt) {
        switch (t) {
          case MARK.DYN:
            if (h1 < 0.45) { ctx.strokeStyle = 'rgba(176,140,90,.55)'; ctx.beginPath(); ctx.moveTo(x, y + 6); ctx.quadraticCurveTo(x + 5, y + 3 + h2 * 2, x + 10, y + 6); ctx.stroke(); }
            break;
          case MARK.STEN:
            if (h1 < 0.35) { ctx.fillStyle = '#8f7a62'; ctx.beginPath(); ctx.ellipse(x + 2 + h2 * 6, y + 3 + h1 * 12, 1.4, 1, h2 * 3, 0, 7); ctx.fill(); }
            break;
          case MARK.PLATA:
            if (h1 < 0.3) { ctx.strokeStyle = 'rgba(110,70,48,.6)'; ctx.beginPath(); ctx.moveTo(x + 1, y + 2 + h2 * 6); ctx.lineTo(x + 5, y + 4); ctx.lineTo(x + 9, y + 2 + h1 * 20); ctx.stroke(); }
            break;
          case MARK.SALT:
            if (h1 < 0.5) { ctx.strokeStyle = 'rgba(170,160,140,.7)'; ctx.beginPath(); ctx.moveTo(x, y + 5); ctx.lineTo(x + 4, y + 4 + h2 * 3); ctx.lineTo(x + 10, y + 5); ctx.moveTo(x + 4, y + 4 + h2 * 3); ctx.lineTo(x + 5, y + 10); ctx.stroke(); }
            break;
          case MARK.FARA:
            if (h1 < 0.4) { ctx.fillStyle = '#a08a6c'; ctx.beginPath(); ctx.arc(x + 2 + h2 * 6, y + 2 + h1 * 15, 0.8, 0, 7); ctx.arc(x + 6 + h1 * 6, y + 7 - h2 * 4, 0.6, 0, 7); ctx.fill(); }
            break;
        }
      }
      if (st === 1) gras(x, y, i);
      else if (st === 2) { gras(x, y, i); if (h1 < 0.6) buske(x, y, i); else blommor(x, y, i); }
      else if (st === 3) trad(x, y, i);
    }
  }

  function rita(kam, spelare, opt) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    if (smutsig) { octx.putImageData(img, 0, 0); gctx.putImageData(gimg, 0, 0); smutsig = false; }
    const lage = opt.hemma ? opt.kartlage || 'spel' : 'spel';   // utan hemma vet vi inte var i verkligheten öknen ligger
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = lage === 'spel' ? '#7d6548' : '#e8e4dc'; ctx.fillRect(0, 0, w, h);
    if (lage !== 'spel') osm.rita(ctx, kam, opt.hemma, MITT, w, h, dpr);
    ctx.translate(w / 2, h / 2); ctx.scale(kam.zoom, kam.zoom); ctx.translate(-kam.x, -kam.y);
    ctx.imageSmoothingEnabled = kam.zoom < 1.2;
    if (lage === 'spel') {
      ctx.drawImage(off, 0, 0, STORLEK * RUTA, STORLEK * RUTA);
      if (kam.zoom >= 1.2) dekor(kam, w, h);
    } else if (lage === 'blandat') {
      ctx.globalAlpha = opt.gronOpacitet ?? 0.85;
      ctx.imageSmoothingEnabled = false;   // skarpa rutor även utzoomat, annars bleks kanterna ut mot kartan
      ctx.drawImage(gron, 0, 0, STORLEK * RUTA, STORLEK * RUTA);
      if (kam.zoom >= 1.2) dekor(kam, w, h, true);
      ctx.globalAlpha = 1;
    }
    if (opt.oaser) for (const o of opt.oaser) ritaOas(ctx, o, kam.zoom, opt.tid || 0);   // bara ritad ovanpå, ändrar ingen mark
    if (opt.rutt && opt.rutt.length > 1) {
      ctx.strokeStyle = 'rgba(40,90,200,.75)'; ctx.lineWidth = 2.5 / kam.zoom; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(opt.rutt[0].x, opt.rutt[0].y);
      for (let k = 1; k < opt.rutt.length; k++) ctx.lineTo(opt.rutt[k].x, opt.rutt[k].y);
      ctx.stroke();
    }
    if (opt.visaRadie) {
      ctx.strokeStyle = 'rgba(60,150,70,.9)'; ctx.lineWidth = 1.5 / kam.zoom; ctx.setLineDash([6 / kam.zoom, 4 / kam.zoom]);
      ctx.beginPath(); ctx.arc(spelare.x, spelare.y, opt.radieM, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    }
    if (opt.boostLage) {
      ctx.fillStyle = 'rgba(233,185,73,.12)'; ctx.strokeStyle = 'rgba(200,140,40,.95)'; ctx.lineWidth = 2 / kam.zoom;
      ctx.beginPath(); ctx.arc(spelare.x, spelare.y, NPH.boostRackvidd, 0, 7); ctx.fill(); ctx.stroke();
    }
    if (opt.boostEffekt) {
      const e = opt.boostEffekt; ctx.strokeStyle = `rgba(90,170,60,${e.alfa})`; ctx.lineWidth = 3 / kam.zoom;
      ctx.beginPath(); ctx.arc(e.x, e.y, NPH.boostRadie * (2 - e.alfa), 0, 7); ctx.stroke();
    }
    ctx.save(); ctx.translate(spelare.x, spelare.y); ctx.scale(1 / kam.zoom, 1 / kam.zoom);
    ritaFigur(ctx, opt.karaktar, 1.15); ctx.restore();
  }

  return { rita, uppdateraRuta, uppdateraAlla, skarmTillVarld };
}
