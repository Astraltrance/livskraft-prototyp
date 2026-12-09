// Påhittad öken: 1000 × 1000 rutor à 10 m (10 × 10 km). Ren logik, ingen DOM.

export const MARK = { SAND: 0, DYN: 1, STEN: 2, PLATA: 3, FARA: 4, SALT: 5 };
export const MARK_NAMN = ['Sandslätt', 'Sanddyn', 'Stenöken', 'Klippplatå', 'Uttorkad flodfåra', 'Saltsänka'];
export const RUTA = 10;
export const STORLEK = 1000;
export const MITT = (STORLEK * RUTA) / 2;

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Värdebrus utan upprepning: hash av heltalskoordinater.
function skapaBrus(fro) {
  const h = (x, y) => {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(fro, 2246822519);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const s = t => t * t * (3 - 2 * t);
  const v = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = s(x - xi), fy = s(y - yi);
    const a = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * fx;
    const b = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * fx;
    return a + (b - a) * fy;
  };
  return (x, y, skala) => v(x / skala, y / skala) * 0.55 + v(x / (skala / 2.3) + 31, y / (skala / 2.3) + 7) * 0.3 + v(x / (skala / 6) + 9, y / (skala / 6) + 53) * 0.15;
}

export function rutaVid(varld, xm, ym) {
  const rx = Math.floor(xm / RUTA), ry = Math.floor(ym / RUTA);
  if (rx < 0 || ry < 0 || rx >= STORLEK || ry >= STORLEK) return -1;
  return ry * STORLEK + rx;
}

export function skapaVarld(fro = 42) {
  const S = STORLEK, N = S * S, rnd = mulberry32(fro);
  const hojd = skapaBrus(fro), dynmask = skapaBrus(fro + 1), fuktbrus = skapaBrus(fro + 2);
  const typ = new Uint8Array(N), fukt = new Uint8Array(N);
  const vinkel = rnd() * Math.PI, ca = Math.cos(vinkel), sa = Math.sin(vinkel);

  // 1. Platåer, stenöken, dynfält och sandslätt.
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const h = hojd(x, y, 140), i = y * S + x;
    if (h > 0.7) typ[i] = MARK.PLATA;
    else if (h > 0.6) typ[i] = MARK.STEN;
    else if (dynmask(x, y, 220) > 0.52) {
      const band = Math.sin((x * ca + y * sa) / 6 + hojd(x, y, 40) * 9);
      typ[i] = band > 0.25 ? MARK.DYN : MARK.SAND;
    } else typ[i] = MARK.SAND;
  }

  // 2. Saltsänkor.
  const antalSalt = 3 + Math.floor(rnd() * 3);
  for (let k = 0; k < antalSalt; k++) {
    const cx = 80 + rnd() * (S - 160), cy = 80 + rnd() * (S - 160), r = 15 + rnd() * 22;
    for (let y = Math.floor(cy - r * 1.6); y <= cy + r * 1.6; y++) for (let x = Math.floor(cx - r * 1.6); x <= cx + r * 1.6; x++) {
      if (x < 0 || y < 0 || x >= S || y >= S) continue;
      const d = Math.hypot(x - cx, (y - cy) * 1.3) + (hojd(x * 4, y * 4, 30) - 0.5) * 14;
      if (d < r && typ[y * S + x] !== MARK.PLATA) typ[y * S + x] = MARK.SALT;
    }
  }

  // 3. Uttorkade flodfåror: slingrande vandringar som ibland förgrenar sig.
  const fara = (x, y, riktning, langd, bredd) => {
    for (let n = 0; n < langd; n++) {
      riktning += (rnd() - 0.5) * 0.35 + Math.sin(n / 23) * 0.04;
      x += Math.cos(riktning); y += Math.sin(riktning);
      if (x < 0 || y < 0 || x >= S || y >= S) return;
      for (let dy = -bredd; dy <= bredd; dy++) for (let dx = -bredd; dx <= bredd; dx++) {
        const px = Math.round(x) + dx, py = Math.round(y) + dy;
        if (px >= 0 && py >= 0 && px < S && py < S && typ[py * S + px] !== MARK.SALT) typ[py * S + px] = MARK.FARA;
      }
      if (bredd > 0 && rnd() < 0.004) fara(x, y, riktning + (rnd() < 0.5 ? 0.9 : -0.9), langd * 0.4, bredd - 1);
    }
  };
  const antalFaror = 4 + Math.floor(rnd() * 3);
  for (let k = 0; k < antalFaror; k++) {
    const sida = Math.floor(rnd() * 4), p = 100 + rnd() * (S - 200);
    const [x, y, r] = [[p, 0, Math.PI / 2], [S - 1, p, Math.PI], [p, S - 1, -Math.PI / 2], [0, p, 0]][sida];
    fara(x, y, r + (rnd() - 0.5) * 0.6, 700 + rnd() * 500, 1);
  }

  // 4. Fukt: brus + närhet till fåror och sänkor (avståndskarta, max 25 rutor).
  const avst = new Uint8Array(N).fill(255), ko = new Int32Array(N);
  let huvud = 0, svans = 0;
  for (let i = 0; i < N; i++) if (typ[i] === MARK.FARA || typ[i] === MARK.SALT) { avst[i] = 0; ko[svans++] = i; }
  while (huvud < svans) {
    const i = ko[huvud++], d = avst[i]; if (d >= 25) continue;
    const x = i % S, y = (i / S) | 0;
    if (x > 0 && avst[i - 1] > d + 1) { avst[i - 1] = d + 1; ko[svans++] = i - 1; }
    if (x < S - 1 && avst[i + 1] > d + 1) { avst[i + 1] = d + 1; ko[svans++] = i + 1; }
    if (y > 0 && avst[i - S] > d + 1) { avst[i - S] = d + 1; ko[svans++] = i - S; }
    if (y < S - 1 && avst[i + S] > d + 1) { avst[i + S] = d + 1; ko[svans++] = i + S; }
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, nara = avst[i] <= 25 ? 1 - avst[i] / 26 : 0;
    const torr = typ[i] === MARK.DYN ? 0.6 : 1;
    fukt[i] = Math.min(255, Math.round((fuktbrus(x, y, 90) * 0.4 * torr + nara * 0.6) * 255));
  }

  return { typ, fukt, fuktBas: fukt.slice(), start: { x: MITT + RUTA / 2, y: MITT + RUTA / 2 } };   // fuktBas: orörd, oaser läggs på fukt
}
