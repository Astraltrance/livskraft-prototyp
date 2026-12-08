// Påhittad värld: 200 × 200 rutor à 10 m (2 × 2 km). Ren logik, ingen DOM.

export const MARK = { VAG: 0, STIG: 1, HUS: 2, SJO: 3, A: 4, SKOG: 5, PARK: 6, FALT: 7, BERG: 8, ANG: 9 };
export const MARK_NAMN = ['Väg', 'Stig', 'Byggnad', 'Sjö', 'Vattendrag', 'Skog', 'Park', 'Fält', 'Berg', 'Äng'];
export const RUTA = 10;
export const STORLEK = 200;

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Värdebrus med flera oktaver, värden ~0..1.
function skapaBrus(rnd) {
  const N = 64, g = new Float32Array(N * N).map(() => rnd());
  const s = t => t * t * (3 - 2 * t);
  const v = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = s(x - xi), fy = s(y - yi);
    const at = (a, b) => g[((b % N + N) % N) * N + ((a % N + N) % N)];
    const top = at(xi, yi) * (1 - fx) + at(xi + 1, yi) * fx;
    const bot = at(xi, yi + 1) * (1 - fx) + at(xi + 1, yi + 1) * fx;
    return top * (1 - fy) + bot * fy;
  };
  return (x, y) => (v(x / 24, y / 24) * 0.6 + v(x / 10 + 17, y / 10 + 5) * 0.3 + v(x / 4 + 40, y / 4) * 0.1);
}

export function rutaVid(varld, xm, ym) {
  const rx = Math.floor(xm / RUTA), ry = Math.floor(ym / RUTA);
  if (rx < 0 || ry < 0 || rx >= STORLEK || ry >= STORLEK) return -1;
  return ry * STORLEK + rx;
}

export function skapaVarld(fro = 42) {
  const rnd = mulberry32(fro), brus = skapaBrus(rnd), brus2 = skapaBrus(rnd);
  const S = STORLEK, typ = new Uint8Array(S * S);
  const satt = (x, y, t) => { if (x >= 0 && y >= 0 && x < S && y < S) typ[y * S + x] = t; };
  const hamta = (x, y) => (x >= 0 && y >= 0 && x < S && y < S ? typ[y * S + x] : -1);

  // 1. Natur: berg i nordost, skog, fält och äng efter brus.
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nordost = Math.max(0, 1 - Math.hypot(x - 185, y - 15) / 90);
    const h = brus(x, y) * 0.7 + nordost * 0.75;
    const f = brus2(x, y);
    let t = MARK.ANG;
    if (h > 0.78) t = MARK.BERG;
    else if (f > 0.56) t = MARK.SKOG;
    else if (f < 0.4) t = MARK.FALT;
    typ[y * S + x] = t;
  }

  // 2. Sjö i sydväst.
  const sjo = { x: 50 + rnd() * 10, y: 145 + rnd() * 10, r: 22 };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x - sjo.x, (y - sjo.y) * 1.2) + (brus(x * 3, y * 3) - 0.5) * 14;
    if (d < sjo.r) satt(x, y, MARK.SJO);
  }

  // 3. Å från sjön österut mot kanten.
  let ay = sjo.y - 4, fas = rnd() * 6;
  for (let x = Math.floor(sjo.x + sjo.r - 4); x < S; x++) {
    ay += Math.sin(x / 9 + fas) * 0.9 + (rnd() - 0.5) * 0.6;
    ay = Math.max(20, Math.min(S - 5, ay));
    for (let w = -1; w <= 1; w++) if (hamta(x, Math.round(ay) + w) !== MARK.SJO) satt(x, Math.round(ay) + w, MARK.A);
  }

  // 4. By: rutnät av vägar, kvarter med hus och parker.
  const by = { x: 105, y: 85, r: 38 };
  const iBy = (x, y) => Math.hypot(x - by.x, y - by.y) < by.r + (brus(x * 2, y * 2) - 0.5) * 12;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (!iBy(x, y) || hamta(x, y) === MARK.SJO) continue;
    const gx = (x - by.x + 1000) % 11, gy = (y - by.y + 1000) % 11;
    if (gx === 0 || gy === 0) { satt(x, y, MARK.VAG); continue; }
    const kvarter = Math.floor((x - by.x + 1000) / 11) * 31 + Math.floor((y - by.y + 1000) / 11) * 17;
    const park = mulberry32(kvarter + fro)() < 0.18;
    if (park) { satt(x, y, MARK.PARK); continue; }
    const kant = gx === 1 || gx === 10 || gy === 1 || gy === 10;
    const tomt = (gx % 3 !== 0) && (gy % 3 !== 0);
    satt(x, y, tomt && !kant ? MARK.HUS : MARK.PARK);
  }

  // 5. Landsvägar ut från byn (bro över ån).
  const vag = (x0, y0, x1, y1) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) {
      const x = Math.round(x0 + (x1 - x0) * i / n), y = Math.round(y0 + (y1 - y0) * i / n + Math.sin(i / 14) * 3);
      if (hamta(x, y) !== MARK.SJO) satt(x, y, MARK.VAG);
    }
  };
  vag(by.x, by.y, S - 1, by.y + 30);
  vag(by.x, by.y, by.x - 10, S - 1);
  vag(by.x, by.y, 0, by.y - 20);
  vag(by.x, by.y, by.x + 20, 0);

  // 6. Stigar: slumpvandringar genom natur.
  for (let s = 0; s < 7; s++) {
    let x = Math.floor(rnd() * S), y = Math.floor(rnd() * S), dx = rnd() < 0.5 ? 1 : -1, dy = 0;
    for (let i = 0; i < 160; i++) {
      const t = hamta(x, y);
      if (t === MARK.SKOG || t === MARK.FALT || t === MARK.ANG || t === MARK.BERG || t === MARK.PARK) satt(x, y, MARK.STIG);
      if (rnd() < 0.15) [dx, dy] = rnd() < 0.5 ? [rnd() < 0.5 ? 1 : -1, 0] : [0, rnd() < 0.5 ? 1 : -1];
      x = Math.max(0, Math.min(S - 1, x + dx)); y = Math.max(0, Math.min(S - 1, y + dy));
    }
  }

  // Start: vägruta närmast byns mitt.
  let start = { x: by.x * RUTA + 5, y: by.y * RUTA + 5 }, bast = Infinity;
  for (let y = by.y - 12; y <= by.y + 12; y++) for (let x = by.x - 12; x <= by.x + 12; x++) {
    const d = Math.hypot(x - by.x, y - by.y);
    if (hamta(x, y) === MARK.VAG && d < bast) { bast = d; start = { x: x * RUTA + 5, y: y * RUTA + 5 }; }
  }

  return { typ, vit: new Float32Array(S * S), start };
}
