// GPX-import: läser spårpunkter (t.ex. från Samsung Health), räknar om till
// världskoordinater i meter och delar rutten i segment. Ren logik utan DOM.

const M_PER_GRAD = 111320; // meter per breddgrad
const MAX_KMH = 250; // snabbare än så är ett GPS-hopp
const PAUS_KMH = 1;

function attr(tagg, namn) {
  const m = tagg.match(new RegExp(`\\b${namn}\\s*=\\s*["']([^"']*)["']`));
  return m ? Number(m[1]) : NaN;
}

const MIN_T = Date.UTC(2000, 0, 1), MAX_T = Date.UTC(2100, 0, 1); // rimliga tider; annat räknas som saknat
const DYGN = 86400000;

// Kalenderdagen i telefonens tidszon (inte UTC), så att dygnsgränsen ligger vid midnatt.
export function lokalDag(t) {
  return Math.floor((t - new Date(t).getTimezoneOffset() * 60000) / DYGN);
}

// Linjär genomläsning: texten delas vid varje <trkpt, och en punkts innehåll letas bara
// fram till nästa punkt. Trasiga filer med oavslutade taggar blir då inte kvadratiskt långsamma.
export function lasGpx(text) {
  const delar = String(text ?? '').split('<trkpt');
  const pkt = [];
  let saknarTid = false;
  for (let k = 1; k < delar.length; k++) {
    const d = delar[k];
    if (!/^[\s/>]/.test(d)) continue; // t.ex. <trkptx
    const slut = d.indexOf('>');
    if (slut < 0) continue;
    const lat = attr(d.slice(0, slut), 'lat'), lon = attr(d.slice(0, slut), 'lon');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const kropp = d.slice(slut + 1), stopp = kropp.indexOf('</trkpt>');
    const tm = (stopp < 0 ? kropp : kropp.slice(0, stopp)).match(/<time>([^<]{1,64})<\/time>/);
    const t = tm ? Date.parse(tm[1].trim()) : NaN;
    if (!(t >= MIN_T && t < MAX_T)) { saknarTid = true; continue; }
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

// Världens mitt läggs i ett rutnät på ungefär en kilometer i stället för på promenadens första
// punkt, som oftast är spelarens hem. Kartan och promenaderna räknas från samma mitt och stämmer därför.
export function grovHemma({ lat, lon }) {
  const avrunda = (v, steg) => Number((Math.round(v / steg) * steg).toFixed(2));
  return { lat: avrunda(lat, 0.01), lon: avrunda(lon, 0.02) };
}

// Speltillstånd som kan delas: utan läge i verkligheten och utan promenadernas tider.
export const utanPlats = S => ({ ...S, hemma: null, importerade: [] });

// Samma omräkning som tillVarld, åt båda hållen, för en enskild punkt. Används av den
// verkliga kartan så att kartrutor och promenader hamnar på exakt samma ställe.
export function latLonTillVarld(lat, lon, hemma, mittM) {
  const mPerLon = M_PER_GRAD * Math.cos(hemma.lat * Math.PI / 180);
  return { x: mittM + (lon - hemma.lon) * mPerLon, y: mittM - (lat - hemma.lat) * M_PER_GRAD };
}
export function varldTillLatLon(x, y, hemma, mittM) {
  const mPerLon = M_PER_GRAD * Math.cos(hemma.lat * Math.PI / 180);
  return { lat: hemma.lat - (y - mittM) / M_PER_GRAD, lon: hemma.lon + (x - mittM) / mPerLon };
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
