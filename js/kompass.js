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

export function startaKompass(knapp, ros, toast) {
  const reduceraRorelse = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let mal = null, visad = 0, lyssnar = false, fatt = false, raf = 0, senastEtikett = '';

  function satt(text) {
    if (text === senastEtikett) return;
    senastEtikett = text; knapp.setAttribute('aria-label', text); knapp.title = text;
  }

  function rita() {
    raf = 0;
    if (mal === null) return;
    // Kortaste vägen runt cirkeln, mjukt mot målet.
    let diff = norm(mal - visad + 180) - 180;
    visad = reduceraRorelse || Math.abs(diff) < 0.3 ? mal : norm(visad + diff * 0.2);
    ros.style.transform = `rotate(${-visad}deg)`;
    satt(`Kompass: du är vänd mot ${riktningsNamn(mal)} (${Math.round(mal)}°)`);
    if (visad !== mal) raf = requestAnimationFrame(rita);
  }

  function vidHandelse(e) {
    const r = riktningFranHandelse(e, skarmVinkel());
    if (r === null) return;
    if (!fatt) { fatt = true; knapp.classList.add('aktiv'); }
    mal = r;
    if (!raf) raf = requestAnimationFrame(rita);
  }

  function lyssna() {
    if (lyssnar) return;
    lyssnar = true;
    // Absoluta händelser där de finns; vanliga deviceorientation behövs för iOS (webkitCompassHeading).
    if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', vidHandelse);
    else window.addEventListener('deviceorientation', vidHandelse);
  }

  const kravTillstand = typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
  const harSensor = typeof DeviceOrientationEvent !== 'undefined' && window.isSecureContext !== false;

  // Lyssna direkt: där tillstånd inte krävs (Android) börjar kompassen röra sig av sig själv.
  // På iOS kommer inga händelser förrän användaren tryckt och godkänt.
  if (!harSensor) satt('Kompass: ingen riktningssensor – norr är uppåt');
  else { satt(kravTillstand ? 'Kompass: tryck för att slå på' : 'Kompass: norr är uppåt'); lyssna(); }

  knapp.onclick = async () => {
    if (fatt) { toast(`Du är vänd mot ${riktningsNamn(mal)} (${Math.round(mal)}°). Kartan visar alltid norr uppåt.`); return; }
    if (!harSensor) { toast('Den här enheten saknar kompass – norr är uppåt på kartan'); return; }
    if (kravTillstand) {
      try {
        if (await DeviceOrientationEvent.requestPermission() !== 'granted') { toast('Kompassen behöver tillgång till rörelse och riktning'); return; }
      } catch { toast('Kompassen kunde inte slås på'); return; }
    }
    lyssna();
    toast('Kompassen söker riktning …');
    setTimeout(() => {
      if (fatt) return;
      // I en inbäddad ram (t.ex. en delad förhandsvisning) kan webbläsaren spärra riktningssensorn.
      let inbaddad = false; try { inbaddad = window.self !== window.top; } catch { inbaddad = true; }
      toast(inbaddad ? 'Kompassen är spärrad i den här förhandsvisningen – öppna spelet direkt i webbläsaren' : 'Ingen kompass hittades i den här enheten', 4000);
    }, 2000);
  };
}
