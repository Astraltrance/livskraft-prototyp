// GPX-import: läser spårpunkter (t.ex. från Samsung Health), räknar om till
// världskoordinater i meter och delar rutten i segment. Ren logik utan DOM.

const M_PER_GRAD = 111320; // meter per breddgrad
const MAX_KMH = 250; // snabbare än så är ett GPS-hopp
const PAUS_KMH = 1;

function attr(tagg, namn) {
  const m = tagg.match(new RegExp(`\\b${namn}\\s*=\\s*["']([^"']*)["']`));
  return m ? Number(m[1]) : NaN;
}

export function lasGpx(text) {
  const pkt = [];
  let saknarTid = false;
  const re = /<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/g;
  for (let m; (m = re.exec(String(text ?? ''))); ) {
    const lat = attr(m[1], 'lat'), lon = attr(m[1], 'lon');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const tm = (m[2] || '').match(/<time>([^<]+)<\/time>/);
    const t = tm ? Date.parse(tm[1].trim()) : NaN;
    if (!Number.isFinite(t)) { saknarTid = true; continue; }
    pkt.push({ lat, lon, t });
  }
  if (!pkt.length) throw new Error(saknarTid ? 'Rutten saknar tider' : 'Filen innehåller ingen rutt');
  return pkt.sort((a, b) => a.t - b.t);
}

export function promenadId(pkt) {
  return `${pkt[0].t}-${pkt.length}`;
}

// Hemma hamnar i (mittM, mittM). x växer österut, y söderut. Punkter längre än maxM
// från mitten i någon led ligger utanför kartan och räknas i stället för att ritas.
export function tillVarld(pkt, hemma, mittM, maxM) {
  const mPerLon = M_PER_GRAD * Math.cos(hemma.lat * Math.PI / 180);
  const pts = [];
  let utanfor = 0;
  for (const p of pkt) {
    const ox = (p.lon - hemma.lon) * mPerLon, oy = -(p.lat - hemma.lat) * M_PER_GRAD;
    if (Math.abs(ox) >= maxM || Math.abs(oy) >= maxM) { utanfor++; continue; }
    pts.push({ x: mittM + ox, y: mittM + oy, t: p.t });
  }
  return { pts, utanfor };
}

// Punkterna slås ihop till fönster om minst 20 m nettoförflyttning eller 30 s, så att
// GPS-brus när man står still (någon meter per sekund) blir paus i stället för rörelse.
const FONSTER_M = 20, FONSTER_S = 30;

function seg(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, km = Math.hypot(dx, dy) / 1000, minuter = (b.t - a.t) / 60000;
  const kmh = km / (minuter / 60);
  return { x0: a.x, y0: a.y, dx, dy, km, minuter, kmh, t: a.t, paus: kmh < PAUS_KMH };
}

export function segment(pts) {
  const ut = [];
  let a = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const b = pts[i], dt = (b.t - a.t) / 1000;
    if (!(dt > 0)) continue;
    const net = Math.hypot(b.x - a.x, b.y - a.y);
    if (net < FONSTER_M && dt < FONSTER_S && i < pts.length - 1) continue;
    const g = seg(a, b);
    if (g.kmh <= MAX_KMH) ut.push(g);
    a = b;
  }
  return ut;
}
