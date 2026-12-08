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

export function segment(pts) {
  const ut = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dx = b.x - a.x, dy = b.y - a.y, km = Math.hypot(dx, dy) / 1000;
    const minuter = (b.t - a.t) / 60000;
    if (!(minuter > 0)) continue;
    const kmh = km / (minuter / 60);
    if (kmh > MAX_KMH) continue;
    ut.push({ x0: a.x, y0: a.y, dx, dy, km, minuter, kmh, t: a.t, paus: kmh < PAUS_KMH });
  }
  return ut;
}
