// GPS-filter: omvandlar positioner till förflyttning i meter. Platshållargränser (designområde 11).
export const GPS_GRANS = { maxNoggrannhetM: 30, maxKmh: 250, driftM: 3 };
const M_PER_GRAD = 111320;

// Ett steg mellan två fixar. Driftgränsen växer med osäkerheten i båda punkterna.
export function gpsSteg(fore, nu) {
  const ogiltig = { dx: 0, dy: 0, kmh: 0, giltig: false, drift: false };
  if (!fore || !nu || nu.acc > GPS_GRANS.maxNoggrannhetM) return ogiltig;
  const dt = (nu.t - fore.t) / 1000;
  if (!(dt > 0)) return ogiltig;
  const dy = (nu.lat - fore.lat) * M_PER_GRAD;
  const dx = (nu.lon - fore.lon) * M_PER_GRAD * Math.cos((nu.lat * Math.PI) / 180);
  const d = Math.hypot(dx, dy), kmh = (d / dt) * 3.6;
  if (kmh > GPS_GRANS.maxKmh) return ogiltig;
  if (d < Math.max(GPS_GRANS.driftM, (fore.acc || 0) + (nu.acc || 0))) return { dx: 0, dy: 0, kmh: 0, giltig: true, drift: true };
  return { dx, dy, kmh, giltig: true, drift: false };
}

// Håller referenspunkten: korta steg ackumuleras tills de passerar driftgränsen.
// steg(fix) → { dx, dy, kmh, minuter } vid verklig förflyttning, annars null.
export function skapaGpsSparare() {
  let fore = null;
  const ok = f => f.acc <= GPS_GRANS.maxNoggrannhetM;
  return {
    steg(nu) {
      if (!fore) { if (ok(nu)) fore = nu; return null; }
      const r = gpsSteg(fore, nu);
      if (!r.giltig) { if (ok(nu)) fore = nu; return null; }   // hopp: ny utgångspunkt, ingen sträcka
      if (r.drift) return null;                                // behåll utgångspunkten
      const minuter = (nu.t - fore.t) / 60000; fore = nu;
      return { dx: r.dx, dy: r.dy, kmh: r.kmh, minuter };
    },
    nollstall() { fore = null; },
  };
}
