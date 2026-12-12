// Riktig kompass: kompassrosen vrids efter telefonens riktningssensor så att N pekar mot verklig norr.
// Kartan är fortfarande låst mot norr – kompassen visar bara åt vilket håll telefonen är vänd.
//
// Källor, i den ordning de används:
//  - iOS Safari: deviceorientation med webkitCompassHeading (kräver tillstånd via tryck).
//  - Android Chrome m.fl.: deviceorientationabsolute (alpha mot jordens norr, inget tillstånd).
//  - Övriga: deviceorientation med absolute === true.
// Saknas sensor (t.ex. dator) står kompassen still med N uppåt.

const RIKTNINGAR = ['norr', 'nordost', 'öster', 'sydost', 'söder', 'sydväst', 'väster', 'nordväst'];
const norm = v => ((v % 360) + 360) % 360;

// Skärmens vridning (liggande läge) påverkar vad "uppåt på skärmen" betyder.
const skarmVinkel = () => (screen.orientation && typeof screen.orientation.angle === 'number')
  ? screen.orientation.angle : (typeof window.orientation === 'number' ? window.orientation : 0);

// Kompassriktning (grader medurs från norr) som skärmens överkant pekar mot, eller null.
export function riktningFranHandelse(e, vinkel = 0) {
  if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) return norm(e.webkitCompassHeading + vinkel);
  if (e.absolute && typeof e.alpha === 'number') return norm(360 - e.alpha + vinkel);
  return null;
}

export const riktningsNamn = grader => RIKTNINGAR[Math.round(norm(grader) / 45) % 8];

// Riktning ur en kvaternion från AbsoluteOrientationSensor (jordens ram: x öster, y norr, z upp).
// Använder telefonens överkant när den ligger platt och baksidan (kameran) när den hålls upprätt.
export function riktningFranKvaternion([x, y, z, w]) {
  const topp = [2 * (x * y - z * w), 1 - 2 * (x * x + z * z)];
  const bak = [-2 * (x * z + y * w), -2 * (y * z - x * w)];
  const [o, n] = Math.hypot(...topp) >= Math.hypot(...bak) ? topp : bak;
  if (Math.hypot(o, n) < 1e-6) return null;
  return norm(Math.atan2(o, n) * 180 / Math.PI);
}

export function startaKompass(knapp, ros, toast) {
  const reduceraRorelse = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let mal = null, visad = 0, fatt = false, raf = 0, senastEtikett = '';
  // Felsökning: vad telefonen faktiskt skickar. Visas när man trycker och inget fungerar.
  const diag = { abs: 0, rel: 0, utanAlpha: 0, sensor: 'ej provad', tillstand: 'ej frågat', kalla: '' };
  const lyssnat = new Set();

  function satt(text) {
    if (text === senastEtikett) return;
    senastEtikett = text; knapp.setAttribute('aria-label', text); knapp.title = text;
  }

  function rita() {
    raf = 0;
    if (mal === null) return;
    // Kortaste vägen runt cirkeln, mjukt mot målet.
    const diff = norm(mal - visad + 180) - 180;
    visad = reduceraRorelse || Math.abs(diff) < 0.3 ? mal : norm(visad + diff * 0.2);
    ros.style.transform = `rotate(${-visad}deg)`;
    satt(`Kompass: du är vänd mot ${riktningsNamn(mal)} (${Math.round(mal)}°)`);
    if (visad !== mal) raf = requestAnimationFrame(rita);
  }

  function ny(r, kalla) {
    if (r === null) return;
    // Första källan som ger värden vinner, så att två källor inte slåss om nålen.
    if (!fatt) { fatt = true; diag.kalla = kalla; knapp.classList.add('aktiv'); }
    else if (diag.kalla !== kalla) return;
    mal = r;
    if (!raf) raf = requestAnimationFrame(rita);
  }

  function vidHandelse(e) {
    if (e.type === 'deviceorientationabsolute') diag.abs++; else diag.rel++;
    if (e.alpha == null && e.webkitCompassHeading == null) diag.utanAlpha++;
    ny(riktningFranHandelse(e, skarmVinkel()), e.type);
  }

  function lyssnaPa(typ) {
    if (lyssnat.has(typ)) return;
    lyssnat.add(typ); window.addEventListener(typ, vidHandelse);
  }

  // Reserv för Chrome: Generic Sensor API, som läser magnetometern direkt.
  function provaSensor() {
    if (fatt || !('AbsoluteOrientationSensor' in window) || diag.sensor === 'igång') return;
    try {
      const s = new AbsoluteOrientationSensor({ frequency: 30, referenceFrame: 'screen' });
      s.addEventListener('reading', () => { if (s.quaternion) ny(riktningFranKvaternion(s.quaternion), 'sensor'); });
      s.addEventListener('error', e => { diag.sensor = `fel: ${e.error && e.error.name || 'okänt'}`; });
      s.start(); diag.sensor = 'igång';
    } catch (e) { diag.sensor = `fel: ${e.name || e}`; }
  }

  function lyssna() {
    // Android Chrome: deviceorientationabsolute. iOS: deviceorientation med webkitCompassHeading.
    // Båda lyssnas på där de finns; riktningFranHandelse tar bara absoluta värden.
    if ('ondeviceorientationabsolute' in window) lyssnaPa('deviceorientationabsolute');
    lyssnaPa('deviceorientation');
    setTimeout(provaSensor, 1500);
  }

  const kravTillstand = typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
  const harSensor = typeof DeviceOrientationEvent !== 'undefined' || 'AbsoluteOrientationSensor' in window;
  let inbaddad = false; try { inbaddad = window.self !== window.top; } catch { inbaddad = true; }

  // Lyssna direkt: där tillstånd inte krävs (Android) börjar kompassen röra sig av sig själv.
  // På iOS kommer inga händelser förrän användaren tryckt och godkänt.
  if (!harSensor) satt('Kompass: ingen riktningssensor – norr är uppåt');
  else { satt('Kompass: tryck för att slå på'); lyssna(); }

  const diagText = () => `Felsökning: absoluta ${diag.abs}, vanliga ${diag.rel}, utan värde ${diag.utanAlpha}, sensor ${diag.sensor}, tillstånd ${diag.tillstand}${window.isSecureContext ? '' : ', ej https'}${inbaddad ? ', inbäddad' : ''}`;

  knapp.onclick = async () => {
    if (fatt) { toast(`Du är vänd mot ${riktningsNamn(mal)} (${Math.round(mal)}°). Kartan visar alltid norr uppåt.`); return; }
    if (!harSensor) { toast('Den här enheten saknar kompass – norr är uppåt på kartan'); return; }
    if (kravTillstand) {
      try { diag.tillstand = await DeviceOrientationEvent.requestPermission(); }
      catch (e) { diag.tillstand = `fel: ${e.name || e}`; }
      if (diag.tillstand === 'denied') { toast('Kompassen behöver tillgång till rörelse och riktning'); return; }
    }
    lyssna(); provaSensor();
    toast('Kompassen söker riktning …');
    setTimeout(() => {
      if (fatt) return;
      const orsak = inbaddad ? 'Kompassen är spärrad i den här förhandsvisningen – öppna spelet direkt i webbläsaren.' : 'Ingen kompassriktning kom fram.';
      toast(`${orsak} ${diagText()}`, 9000);
    }, 2500);
  };
}
