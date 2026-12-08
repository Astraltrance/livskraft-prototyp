// Spelloop, simulator, HUD, säkerhetslås, paneler, sparning och GPS.
import { FARDSATT, XP_TABELL, xpForAvsnitt, levelKrav, nivaBonus, laggTillXp, sakerhetslage, formatYta, rensaTillstand } from './regler.js';
import { skapaVarld, rutaVid, STORLEK, RUTA, MARK_NAMN } from './varld.js';
import { PH, radie, tillampa, vaxa, boost, stadium, gronYtaM2 } from './livskraft.js';
import { skapaGpsSparare, GPS_GRANS } from './gps.js';
import { skapaKamera, skapaRitare, ritaFigur, KARAKTARER } from './rendering.js';
import { oppnaPanel, stangPanel, panelId, dialog, toast, esc } from './paneler.js';

{
const $ = s => document.querySelector(s);
const NYCKEL = 'livskraft-proto-v1', NOTNYCKEL = 'livskraft-proto-noter';
const lagra = { las(k) { try { return localStorage.getItem(k); } catch { return null; } }, skriv(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } } };
const tal = (n, d = 1) => n.toLocaleString('sv-SE', { minimumFractionDigits: d, maximumFractionDigits: d });

const varld = skapaVarld(42);
const nytt = () => ({ level: 1, xp: 0, livXp: 0, stat: { totalM: 0, fysiskM: 0, fysiskMin: 0 }, fardsatt: 'gang', hastighet: 5,
  tidsfaktor: 1, karaktar: null, spelare: { ...varld.start }, boostKlarVid: 0, visaRadie: true, sparadVid: Date.now() });
let S = nytt();
let kmh = 0, skarmAv = false, farthallare = false, gpsPa = false, boostLage = false, boostEffekt = null;
const joy = { x: 0, y: 0 };

// ---------- Sparning ----------
function kodaVit() {
  const u = new Uint8Array(varld.vit.length);
  for (let i = 0; i < u.length; i++) u[i] = Math.min(255, Math.round(varld.vit[i] * 20));
  let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
  return btoa(s);
}
function avkodaVit(b64) {
  const s = atob(b64); if (s.length !== varld.vit.length) throw new Error('fel storlek');
  for (let i = 0; i < s.length; i++) varld.vit[i] = s.charCodeAt(i) / 20;
}
const sparData = () => JSON.stringify({ v: 1, S: { ...S, sparadVid: Date.now() }, vit: kodaVit() });
function spara() { lagra.skriv(NYCKEL, sparData()); }
function laddaFran(text, medTillvaxt) {
  const d = JSON.parse(text);
  if (d.v !== 1 || !d.S || typeof d.vit !== 'string') throw new Error('okänt format');
  const rent = rensaTillstand(d.S, nytt(), Object.keys(KARAKTARER), STORLEK * RUTA - 1);
  avkodaVit(d.vit);
  S = rent;
  if (medTillvaxt) {   // naturen växer medan spelet är stängt (max 30 dygn)
    const min = Math.min(30 * 1440, Math.max(0, (Date.now() - (S.sparadVid || Date.now())) / 60000));
    if (min > 1) vaxa(varld, min);
  }
}
{ const t = lagra.las(NYCKEL); if (t) { try { laddaFran(t, true); } catch { S = nytt(); varld.vit.fill(0); } } }
let noter = []; try { noter = JSON.parse(lagra.las(NOTNYCKEL) || '[]'); } catch { noter = []; }
const sparaNoter = () => lagra.skriv(NOTNYCKEL, JSON.stringify(noter));

// ---------- Karta ----------
const canvas = $('#karta'), ritare = skapaRitare(canvas, varld), kam = skapaKamera();
kam.x = S.spelare.x; kam.y = S.spelare.y;
const uppd = lista => { for (const i of lista) ritare.uppdateraRuta(i); };

// ---------- Förflyttning, livskraft och XP ----------
function forflytta(dx, dy, aktuellKmh, simMin) {
  const fs = FARDSATT[S.fardsatt], d = Math.hypot(dx, dy), max = STORLEK * RUTA - 1;
  if (d > 0) {
    const steg = Math.max(1, Math.ceil(d / 5));
    for (let k = 0; k < steg; k++) {
      const nx = S.spelare.x + dx / steg, ny = S.spelare.y + dy / steg;
      if (nx < 1 || ny < 1 || nx > max || ny > max) {
        S.spelare.x = Math.max(1, Math.min(max, nx)); S.spelare.y = Math.max(1, Math.min(max, ny));
        if (!gpsPa) { joy.x = joy.y = 0; flyttaKnopp(0, 0); toast('Världens kant – prototypen är 2 × 2 km'); }
        break;
      }
      S.spelare.x = nx; S.spelare.y = ny;
      if (fs.livskraft) uppd(tillampa(varld, nx, ny, S.level, { flyttatM: d / steg, minuter: simMin / steg }));
    }
  } else if (fs.livskraft && simMin > 0) {
    uppd(tillampa(varld, S.spelare.x, S.spelare.y, S.level, { flyttatM: 0, minuter: simMin }));
  }
  const xp = xpForAvsnitt({ kmh: aktuellKmh, minuter: simMin, km: d / 1000, A: fs.A, skarmAv, level: S.level });
  if (xp > 0) {
    S.livXp += xp;
    const r = laggTillXp(S, xp); S.level = r.level; S.xp = r.xp;
    if (r.levelUpp) toast(`Level ${S.level}! Livskraftens radie: ${radie(S.level)} m`);
  }
  S.stat.totalM += d;
  if (fs.A > 0 && d > 0) { S.stat.fysiskM += d; S.stat.fysiskMin += simMin; }
}

// ---------- Loop ----------
let senast = performance.now(), hudTid = 0, sparTid = 0, gpsSenast = 0;
function ram(nu) {
  const dt = Math.min(1, (nu - senast) / 1000); senast = nu;   // tappade bildrutor ska inte äta simulerad tid
  if (gpsPa) {
    if (nu - gpsSenast > 15000) kmh = 0;
    if (kmh === 0) forflytta(0, 0, 0, dt / 60);
    uppd(vaxa(varld, dt / 60));
  } else {
    const m = Math.min(1, Math.hypot(joy.x, joy.y)), simMin = dt / 60 * S.tidsfaktor;
    kmh = m * S.hastighet;
    const meter = kmh / 3.6 * dt * S.tidsfaktor;
    let dx = 0, dy = 0;
    if (meter > 0) {   // joystick i skärmled → världsled (kartan kan vara roterad)
      const ux = joy.x / m, uy = joy.y / m, c = Math.cos(-kam.vinkel), s = Math.sin(-kam.vinkel);
      dx = (ux * c - uy * s) * meter; dy = (ux * s + uy * c) * meter;
    }
    forflytta(dx, dy, kmh, simMin);
    uppd(vaxa(varld, simMin));
  }
  if (boostEffekt) { boostEffekt.alfa -= dt * 1.2; if (boostEffekt.alfa <= 0) boostEffekt = null; }
  if (kam.folj) { kam.x = S.spelare.x; kam.y = S.spelare.y; }
  ritare.rita(kam, S.spelare, { visaRadie: S.visaRadie, radieM: radie(S.level), karaktar: S.karaktar, boostLage, boostEffekt });
  if (nu - hudTid > 200) { hudTid = nu; uppdateraHud(); }
  if (nu - sparTid > 10000) { sparTid = nu; spara(); }
  requestAnimationFrame(ram);
}

// ---------- HUD och säkerhetslås ----------
const LAGETEXT = { full: 'Full tillgång', begransad: 'Kartvy – avancerat kräver stopp', last: 'Låst över 8 km/h' };
let lage = 'full', ytaCache = 0, ytaTid = 0;
function uppdateraHud() {
  const krav = levelKrav(S.level);
  $('#lvlnr').textContent = S.level;
  $('#xptext').textContent = `${Math.floor(S.xp)} / ${krav} XP`;
  $('#xpbar').style.width = `${Math.min(100, S.xp / krav * 100)}%`;
  if (performance.now() - ytaTid > 1000) { ytaTid = performance.now(); ytaCache = gronYtaM2(varld); }
  $('#yta').textContent = `Grönt: ${formatYta(ytaCache)}`;
  $('#fartchip').textContent = `${tal(kmh)} km/h · ${FARDSATT[S.fardsatt].namn}${gpsPa ? ' · GPS' : ''}`;
  const N = nivaBonus(S.level), Sb = skarmAv && FARDSATT[S.fardsatt].A > 0 ? 0.25 : 0;
  $('#bonuschip').textContent = `Bonus +${tal((N + Sb) * 100, 1)} %${Sb ? ' (skärm av)' : ''}`;
  const ny = sakerhetslage(kmh);
  if (ny !== lage) {
    lage = ny; document.body.dataset.lage = lage;
    const c = $('#lagechip'); c.className = `chip ${lage}`; c.textContent = LAGETEXT[lage];
    if (lage !== 'full') {
      if (['statistik', 'karaktar', 'installningar', 'meny'].includes(panelId())) stangPanel();
      if (boostLage) { boostLage = false; toast('Boost avbruten – kräver stillastående'); }
    }
  }
  const kvar = Math.max(0, Math.ceil((S.boostKlarVid - Date.now()) / 1000));
  $('#bBoost').textContent = kvar ? `${kvar} s` : boostLage ? 'Avbryt' : 'Boost';
  $('#kompass').style.transform = `rotate(${kam.vinkel}rad)`;
}
const kraverStopp = namn => { if (lage === 'full') return true; toast(`${namn} kräver stillastående`); return false; };

// ---------- Kartgester ----------
const pek = new Map(); let gest = null, flyttat = false, start = null;
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId); pek.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pek.size === 1) { flyttat = false; start = { x: e.clientX, y: e.clientY }; }
  gest = null;
});
canvas.addEventListener('pointermove', e => {
  const p = pek.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (pek.size === 1) {
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) flyttat = true;
    if (!flyttat) return;
    const c = Math.cos(-kam.vinkel), s = Math.sin(-kam.vinkel);
    kam.x -= (dx * c - dy * s) / kam.zoom; kam.y -= (dx * s + dy * c) / kam.zoom; kam.folj = false;
  } else if (pek.size === 2) {
    flyttat = true;
    const [a, b] = [...pek.values()], d = Math.hypot(b.x - a.x, b.y - a.y), v = Math.atan2(b.y - a.y, b.x - a.x);
    if (gest) { kam.zoom = Math.max(0.15, Math.min(8, kam.zoom * d / gest.d)); kam.vinkel += v - gest.v; }
    gest = { d, v };
  }
});
const slapp = e => {
  if (pek.has(e.pointerId) && pek.size === 1 && !flyttat && boostLage) utforBoost(ritare.skarmTillVarld(e.clientX, e.clientY, kam));
  pek.delete(e.pointerId); gest = null;
};
canvas.addEventListener('pointerup', slapp); canvas.addEventListener('pointercancel', slapp);
canvas.addEventListener('wheel', e => { e.preventDefault(); kam.zoom = Math.max(0.15, Math.min(8, kam.zoom * Math.exp(-e.deltaY * 0.0015))); }, { passive: false });
$('#bNorr').onclick = () => { kam.vinkel = 0; };
$('#bCentrera').onclick = () => { kam.folj = true; };

// ---------- Boost ----------
$('#bBoost').onclick = () => {
  if (boostLage) { boostLage = false; return; }
  if (!kraverStopp('Boost')) return;
  if (Date.now() < S.boostKlarVid) { toast('Boosten laddar'); return; }
  boostLage = true; toast(`Tryck på kartan inom ${PH.boostRackvidd} m`);
};
function utforBoost(p) {
  if (lage !== 'full') { boostLage = false; return; }
  const r = boost(varld, S.spelare, p, S.level);
  if (!r) { toast(`Utom räckhåll (max ${PH.boostRackvidd} m)`); return; }
  uppd(r); boostLage = false; S.boostKlarVid = Date.now() + PH.boostLaddningS * 1000;
  boostEffekt = { x: p.x, y: p.y, alfa: 1 };
}

// ---------- Simulator ----------
const knopp = $('#joy i'), joyEl = $('#joy');
function flyttaKnopp(x, y) { knopp.style.transform = `translate(${x * 36}px, ${y * 36}px)`; }
let joyPek = null;
const joyFran = e => {
  const r = joyEl.getBoundingClientRect(), R = r.width / 2 - 12;
  let x = (e.clientX - r.left - r.width / 2) / R, y = (e.clientY - r.top - r.height / 2) / R;
  const m = Math.hypot(x, y); if (m > 0.8) { x /= m; y /= m; }   // nära kanten = full fart
  joy.x = x; joy.y = y; flyttaKnopp(x, y);
};
joyEl.addEventListener('pointerdown', e => { if (gpsPa) return; joyPek = e.pointerId; joyEl.setPointerCapture(e.pointerId); joyFran(e); });
joyEl.addEventListener('pointermove', e => { if (e.pointerId === joyPek) joyFran(e); });
const joySlapp = e => {
  if (e.pointerId !== joyPek) return; joyPek = null;
  if (!farthallare) { joy.x = joy.y = 0; flyttaKnopp(0, 0); }
};
joyEl.addEventListener('pointerup', joySlapp); joyEl.addEventListener('pointercancel', joySlapp);

const valj = $('#fardsatt');
valj.innerHTML = Object.entries(FARDSATT).map(([id, f]) => `<option value="${id}">${esc(f.namn)} – ${f.A === 1 ? 'XP 100 %' : f.A > 0 ? 'XP 25 %' : 'ingen XP'}</option>`).join('');
const hast = $('#hast');
function visaHast() { $('#hastut').textContent = `${tal(S.hastighet)} km/h`; hast.value = S.hastighet; }
function satHastMax() { hast.max = S.fardsatt === 'flyg' ? 900 : S.fardsatt === 'tag' ? 250 : 120; }
valj.onchange = () => { S.fardsatt = valj.value; S.hastighet = FARDSATT[S.fardsatt].kmh; satHastMax(); visaHast(); };
hast.oninput = () => { S.hastighet = +hast.value; $('#hastut').textContent = `${tal(S.hastighet)} km/h`; };
document.querySelectorAll('[data-tid]').forEach(b => b.onclick = () => {
  if (gpsPa) { toast('Tidsacceleration gäller bara simulerat läge'); return; }
  S.tidsfaktor = +b.dataset.tid;
  document.querySelectorAll('[data-tid]').forEach(x => x.setAttribute('aria-pressed', x === b));
});
$('#bFart').onclick = () => {
  farthallare = !farthallare; $('#bFart').setAttribute('aria-pressed', farthallare);
  if (!farthallare && joyPek === null) { joy.x = joy.y = 0; flyttaKnopp(0, 0); }
  toast(farthallare ? 'Farthållare på – figuren fortsätter när du släpper' : 'Farthållare av');
};
$('#bSkarm').onclick = () => { skarmAv = true; $('#skarm').classList.add('pa'); };
$('#skarm').onclick = () => { skarmAv = false; $('#skarm').classList.remove('pa'); };
$('#bDygn').onclick = () => { vaxa(varld, 1440); ritare.uppdateraAlla(); toast('Naturen har vuxit ett dygn'); };
$('#bSimFall').onclick = () => {
  const sim = $('#sim'), stangd = sim.classList.toggle('stangd');
  $('#bSimFall').textContent = stangd ? 'Visa' : 'Dölj'; $('#bSimFall').setAttribute('aria-expanded', !stangd);
  matSim();
};
const matSim = () => document.documentElement.style.setProperty('--simh', `${$('#sim').offsetHeight}px`);
new ResizeObserver(matSim).observe($('#sim'));

// ---------- GPS ----------
let gpsId = null;
const gpsSparare = skapaGpsSparare();
function gpsFel(e) {
  stoppaGps();
  dialog(`GPS är inte tillgänglig här${e && e.message ? ` (${e.message})` : ''}. På en claude.ai-länk blockerar webbläsaren platsdata. Lägg prototypen på en egen https-adress, till exempel GitHub Pages, för att testa med riktig GPS. Simulerat läge fungerar som vanligt.`);
}
function startaGps() {
  if (!('geolocation' in navigator)) return gpsFel();
  try {
    gpsId = navigator.geolocation.watchPosition(p => {
      const nu = { lat: p.coords.latitude, lon: p.coords.longitude, t: p.timestamp, acc: p.coords.accuracy };
      const r = gpsSparare.steg(nu);
      if (r) { forflytta(r.dx, -r.dy, r.kmh, r.minuter); kmh = r.kmh; gpsSenast = performance.now(); }
    }, gpsFel, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    gpsPa = true; joy.x = joy.y = 0; flyttaKnopp(0, 0); joyEl.classList.add('av');
    $('#bGps').setAttribute('aria-pressed', 'true');
    toast('GPS på – välj färdsätt manuellt');
  } catch (e) { gpsFel(e); }
}
function stoppaGps() {
  if (gpsId !== null) try { navigator.geolocation.clearWatch(gpsId); } catch {}
  gpsId = null; gpsSparare.nollstall(); gpsPa = false; kmh = 0;
  joyEl.classList.remove('av'); $('#bGps').setAttribute('aria-pressed', 'false');
}
$('#bGps').onclick = () => (gpsPa ? stoppaGps() : startaGps());

// ---------- Paneler ----------
const PHTAG = '<span class="ph">platshållare</span>';
function visaMeny() {
  const k = lage === 'full';
  const el = oppnaPanel('meny', 'Meny', `<div class="lista">
    <button data-p="statistik" ${k ? '' : 'disabled'}>Statistik${k ? '' : ' – kräver stopp'}</button>
    <button data-p="karaktar" ${k ? '' : 'disabled'}>Byt karaktär${k ? '' : ' – kräver stopp'}</button>
    <button data-p="installningar" ${k ? '' : 'disabled'}>Inställningar och sparning${k ? '' : ' – kräver stopp'}</button>
    <button data-p="regler">Regler och platshållare</button>
    <button data-p="om">Om prototypen</button></div>`);
  el.onclick = e => { const b = e.target.closest('[data-p]'); if (b) PANELER[b.dataset.p](); };
}
$('#bMeny').onclick = visaMeny;

function visaStatistik() {
  let vakna = 0, levande = 0; for (const v of varld.vit) { const s = stadium(v); if (s >= 1) vakna++; if (s === 2) levande++; }
  const rader = [
    ['Total färdsträcka', `${tal(S.stat.totalM / 1000, 2)} km`],
    ['Fysisk förflyttning', `${tal(S.stat.fysiskM / 1000, 2)} km`],
    ['Fysisk förflyttningstid', `${Math.floor(S.stat.fysiskMin / 60)} h ${Math.round(S.stat.fysiskMin % 60)} min`],
    ['Livstids-XP', tal(S.livXp, 1)], ['Level', S.level], ['Nivåbonus', `${tal(nivaBonus(S.level) * 100, 1)} %`],
    ['Grönlagd yta', formatYta(gronYtaM2(varld))], ['Väckta rutor', vakna], ['Levande rutor', levande],
    ['Livskraftens radie', `${radie(S.level)} m ${PHTAG}`],
  ];
  oppnaPanel('statistik', 'Statistik', `<table>${rader.map(([a, b]) => `<tr><td>${a}</td><td class="n">${b === rader[9][1] ? b : esc(b)}</td></tr>`).join('')}</table>
    <p class="liten">Geografiska upptäckter och milstolpar är inte utformade ännu.</p>`);
}

function visaKaraktar(forsta = false) {
  const el = oppnaPanel('karaktar', forsta ? 'Välkommen' : 'Välj karaktär', `
    ${forsta ? `<p>Du är en livskraft som väcker en grå, vilande värld. Allt du ser är en <b>prototyp</b> för att utvärdera reglerna.</p>
    <p class="liten">Styr med joysticken nederst, välj färdsätt och prova 60× tid. Skriv synpunkter med den gula knappen <b>Anteckning</b>.</p><h3>Välj din karaktär</h3>` : `<p class="liten">Karaktären påverkar bara utseendet. ${PHTAG} – fullmånebyte är inte utformat.</p>`}
    <div class="lista">${Object.entries(KARAKTARER).map(([id, k]) => `<button class="val" data-k="${id}" aria-pressed="${S.karaktar === id}"><canvas width="96" height="96" data-k="${id}"></canvas>${esc(k.namn)}</button>`).join('')}</div>`,
  { stang: !forsta });
  el.querySelectorAll('canvas').forEach(c => { const x = c.getContext('2d'); x.translate(48, 52); ritaFigur(x, c.dataset.k, 2.4, false); });
  el.onclick = e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    S.karaktar = b.dataset.k; spara(); stangPanel();
    toast(`Du är nu ${KARAKTARER[S.karaktar].namn.toLowerCase()}`);
  };
}

function visaInstallningar() {
  const el = oppnaPanel('installningar', 'Inställningar', `
    <div class="knappar"><button id="iRadie" aria-pressed="${S.visaRadie}">Visa livskraftsradie</button></div>
    <h3>Exportera</h3><p class="liten">Kopiera texten och spara den utanför telefonens webbläsare.</p>
    <textarea id="iExport" readonly></textarea><div class="knappar"><button id="iKopiera">Kopiera</button></div>
    <h3>Importera</h3><textarea id="iImport" placeholder="Klistra in en export här"></textarea>
    <div class="knappar"><button id="iImportera">Importera</button></div>
    <h3>Börja om</h3><div class="knappar"><button id="iNoll" style="background:var(--las);color:#fff">Nollställ spelet</button></div>
    <p class="liten">Anteckningarna sparas separat och påverkas inte.</p>`);
  el.querySelector('#iExport').value = sparData();
  el.querySelector('#iRadie').onclick = e => { S.visaRadie = !S.visaRadie; e.target.setAttribute('aria-pressed', S.visaRadie); };
  el.querySelector('#iKopiera').onclick = () => kopiera(el.querySelector('#iExport'));
  el.querySelector('#iImportera').onclick = () => {
    try { laddaFran(el.querySelector('#iImport').value.trim(), false); ritare.uppdateraAlla(); valj.value = S.fardsatt; satHastMax(); visaHast(); spara(); stangPanel(); toast('Import klar'); }
    catch { dialog('Texten kunde inte läsas som en export från prototypen.'); }
  };
  el.querySelector('#iNoll').onclick = async () => {
    if (await dialog('Nollställa level, XP och hela den väckta världen? Det går inte att ångra om du inte har en export.', ['Avbryt', 'Nollställ']) !== 'Nollställ') return;
    S = nytt(); varld.vit.fill(0); ritare.uppdateraAlla(); valj.value = S.fardsatt; visaHast(); spara(); kam.folj = true; visaKaraktar(true);
  };
}

function visaRegler() {
  oppnaPanel('regler', 'Regler och platshållare', `
    <h3>XP (godkänt, Del 02–03)</h3>
    <table><tr><th>Hastighet</th><th class="n">XP/min</th><th class="n">XP/km</th><th class="n">Tak</th></tr>
    ${XP_TABELL.map((r, i) => `<tr><td>${['Till 6 km/h', '6–12 km/h', 'Över 12 km/h'][i]}</td><td class="n">${r.a}</td><td class="n">${r.b}</td><td class="n">${r.v} km/h</td></tr>`).join('')}</table>
    <p class="liten">XP = (a × t + b × min(d, v × t / 60)) × A × (1 + S + N). Levelkrav round(250 × L^0,8). Säkerhetsbonus 25 % med skärm av, nivåbonus 0,2 % per level (max 10 %).</p>
    <h3>Säkerhet (godkänt, Del 04)</h3>
    <table><tr><td>0–1 km/h</td><td>Full tillgång</td></tr><tr><td>1–8 km/h</td><td>Karta och grundinfo</td></tr><tr><td>Över 8 km/h</td><td>Låst interaktion</td></tr></table>
    <h3>Påhittade värden ${PHTAG}</h3>
    <table>
      <tr><td>Livskraftens radie</td><td class="n">${PH.radieBas} m + ${PH.radiePerLevel} m/level, max ${PH.radieMax} m</td></tr>
      <tr><td>Väcks vid</td><td class="n">vitalitet ${PH.vaktGrans}</td></tr>
      <tr><td>Levande vid</td><td class="n">vitalitet ${PH.levandeGrans}</td></tr>
      <tr><td>Stillastående tak</td><td class="n">${PH.stillaTak}</td></tr>
      <tr><td>Egen tillväxt</td><td class="n">${PH.tillvaxtPerTimme}/timme</td></tr>
      <tr><td>Boost</td><td class="n">${PH.boostRackvidd} m räckvidd, ${PH.boostRadie} m radie, ${PH.boostLaddningS} s laddning</td></tr>
      <tr><td>XP-avsnitt</td><td class="n">varje bildruta</td></tr>
      <tr><td>GPS-filter</td><td class="n">noggrannhet ≤ ${GPS_GRANS.maxNoggrannhetM} m, hopp > ${GPS_GRANS.maxKmh} km/h, drift < ${GPS_GRANS.driftM} m</td></tr>
      <tr><td>Rutstorlek</td><td class="n">${RUTA} × ${RUTA} m</td></tr>
    </table>
    <h3>Marktyper i världen</h3><p class="liten">${MARK_NAMN.join(', ')}.</p>`);
}

function visaOm() {
  oppnaPanel('om', 'Om prototypen', `
    <p>En slängbar prototyp för att känna på reglerna i Spelbeskrivning v0.1 – inte första versionen av spelet.</p>
    <h3>Så testar du</h3>
    <p>Dra joysticken för att gå. Välj färdsätt: gång, löpning och cykel ger full XP, osäker aktivitet 25 %, motorfordon ingen XP men grönlägger, flyg gör ingenting. Prova 10× eller 60× tid. <b>Farthållare</b> låter figuren gå vidare när du släpper, så att du kan trycka <b>Skärm av</b> och få säkerhetsbonusen. <b>+1 dygn</b> låter naturen växa.</p>
    <h3>Simulerat</h3>
    <p>Aktivitetsigenkänning, bakgrundsregistrering, riktig karta, arter och fullmånebyte finns inte. GPS fungerar bara när sidan ligger på en egen https-adress och skärmen är tänd.</p>
    <h3>Data</h3><p>Allt sparas bara i den här webbläsaren. Använd Exportera för att spara utanför.</p>`);
}

function visaNoter() {
  const ritaLista = () => noter.length
    ? noter.slice().reverse().map((n, ri) => `<div class="not"><div class="liten"><span>${esc(n.tid)} · ${esc(n.kontext)}</span><button data-bort="${noter.length - 1 - ri}">Ta bort</button></div><p>${esc(n.text)}</p></div>`).join('')
    : '<p class="liten">Inga anteckningar ännu.</p>';
  const el = oppnaPanel('noter', 'Anteckningar', `
    <p class="liten">Skriv vad som saknas, skaver eller borde ändras. Läget du är i sparas med anteckningen.</p>
    <textarea id="nText" placeholder="Till exempel: radien känns för liten i början"></textarea>
    <div class="knappar"><button id="nSpara" style="background:var(--liv);color:#fff">Spara</button><button id="nKopiera">Kopiera alla</button></div>
    <textarea id="nUt" readonly hidden></textarea>
    <h3>Sparade (${noter.length})</h3><div class="lista" id="nLista">${ritaLista()}</div>`);
  el.querySelector('#nSpara').onclick = () => {
    const t = el.querySelector('#nText').value.trim(); if (!t) return;
    const d = new Date(), p = v => String(v).padStart(2, '0');
    noter.push({ tid: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`, kontext: `Level ${S.level}, ${FARDSATT[S.fardsatt].namn}, ${LAGETEXT[lage]}`, text: t });
    sparaNoter(); visaNoter(); toast('Anteckning sparad');
  };
  el.querySelector('#nKopiera').onclick = () => {
    const ut = el.querySelector('#nUt');
    ut.value = noter.map(n => `[${n.tid} | ${n.kontext}]\n${n.text}`).join('\n\n') || '(inga anteckningar)';
    kopiera(ut);
  };
  el.querySelector('#nLista').onclick = async e => {
    const b = e.target.closest('[data-bort]'); if (!b) return;
    if (await dialog('Ta bort anteckningen?', ['Avbryt', 'Ta bort']) === 'Ta bort') { noter.splice(+b.dataset.bort, 1); sparaNoter(); visaNoter(); }
  };
}
$('#notknapp').onclick = visaNoter;

async function kopiera(ta) {
  try { await navigator.clipboard.writeText(ta.value); toast('Kopierat'); }
  catch { ta.hidden = false; ta.focus(); ta.select(); toast('Markerat – kopiera manuellt'); }
}

const PANELER = {
  statistik: () => kraverStopp('Statistik') && visaStatistik(),
  karaktar: () => kraverStopp('Karaktärsbyte') && visaKaraktar(),
  installningar: () => kraverStopp('Inställningar') && visaInstallningar(),
  regler: visaRegler, om: visaOm,
};

// ---------- Start ----------
valj.value = S.fardsatt; satHastMax(); visaHast();
document.querySelectorAll('[data-tid]').forEach(x => x.setAttribute('aria-pressed', +x.dataset.tid === S.tidsfaktor));
addEventListener('visibilitychange', () => { if (document.hidden) spara(); });
addEventListener('pagehide', spara);
matSim(); uppdateraHud();
if (!S.karaktar) visaKaraktar(true);
requestAnimationFrame(ram);
}
