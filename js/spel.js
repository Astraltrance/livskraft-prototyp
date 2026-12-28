// Spelloop, simulator, HUD, säkerhetslås, paneler, sparning, spelklocka och GPX-import.
import { FARDSATT, XP_TABELL, xpForAvsnitt, levelKrav, nivaBonus, laggTillXp, sakerhetslage, formatYta, rensaTillstand, skalstock } from './regler.js';
import { skapaVarld, STORLEK, RUTA, MITT, MARK_NAMN } from './varld.js';
import { NPH, STADIER, radie, skapaNatur, passera, vaxa, sprid, boost, gronYtaM2, raknaStadier } from './natur.js';
import { lasGpx, promenadId, tillVarld, segment, lokalDag, grovHemma, utanPlats } from './gpx.js?v=5';
import { kodaNatur, avkodaNatur, kodaLista, avkodaLista } from './sparning.js';
import { FPH, skapaForrad, tjana, spendera, koaPass } from './forrad.js';
import { OPH, LIV, nyOas, hojNivaer, tillampaOaser, spridOaser } from './oaser.js';
import { skapaKamera, skapaRitare, ritaFigur, KARAKTARER } from './rendering.js?v=6';
import { startaKompass } from './kompass.js?v=3';
import { oppnaPanel, stangPanel, panelId, dialog, toast, esc } from './paneler.js';

{
const $ = s => document.querySelector(s);
const NYCKEL = 'livskraft-proto-v1', NOTNYCKEL = 'livskraft-proto-noter', KARTNYCKEL = 'livskraft-proto-kartlage', GRONNYCKEL = 'livskraft-proto-gronska', KARTOKNYCKEL = 'livskraft-proto-karta-ok';
const DYGN = 86400000, MAX_IKAPP_DYGN = 30, UPPSPELNING_MS = 6000;
const lagra = { las(k) { try { return localStorage.getItem(k); } catch { return null; } }, skriv(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  tabort(k) { try { localStorage.removeItem(k); } catch { /* lagringen är avstängd */ } } };
const tal = (n, d = 1) => n.toLocaleString('sv-SE', { minimumFractionDigits: d, maximumFractionDigits: d });

const varld = skapaVarld(42);
const N = skapaNatur();
const nytt = () => ({ level: 1, xp: 0, livXp: 0, stat: { totalM: 0, fysiskM: 0, fysiskMin: 0 }, fardsatt: 'gang', hastighet: 5,
  tidsfaktor: 1, karaktar: null, spelare: { ...varld.start }, boostKlarVid: 0, visaRadie: true, sparadVid: Date.now(),
  hemma: null, dagOffsetMs: 0, importerade: [], senastTickMs: Date.now(), forrad: skapaForrad(), oaser: [], oasSpritt: 0 });
let S = nytt();
let kmh = 0, skarmAv = false, farthallare = false, boostLage = false, boostEffekt = null, uppspelning = null;
const joy = { x: 0, y: 0 };

// ---------- Spelklocka ----------
// Riktig tid plus simulatorns "+1 dygn". Allt som växer räknas mot den här klockan.
const spelNu = () => Date.now() + S.dagOffsetMs;
const spelDag = () => lokalDag(spelNu());   // lokal kalenderdag, samma som för importerade promenader

function nollstallNatur() {
  N.vaxt.fill(0); N.puls.fill(0); N.besok.fill(0); N.dag.fill(0); N.avstand.fill(255); N.stadium.fill(0); N.aktiva.clear();
}

// ---------- Sparning ----------
const sparData = (tillstand = S) => JSON.stringify({ v: 2, S: { ...tillstand, sparadVid: Date.now(), forrad: { ...S.forrad, mal: kodaLista(S.forrad.mal) } }, natur: kodaNatur(N) });
let sparFelVisat = false;
function spara() {
  if (lagra.skriv(NYCKEL, sparData())) { sparFelVisat = false; return; }
  if (sparFelVisat) return;
  sparFelVisat = true;
  dialog('Spelet kunde inte sparas – webbläsarens lagring är full eller avstängd. Spara en kopia via Meny → Inställningar → Exportera, annars kan det senaste gå förlorat.');
}
function laddaFran(text) {
  const d = JSON.parse(text);
  if (!d || d.v !== 2 || !d.S || typeof d.natur !== 'string') throw new Error('okänt format');
  if (d.S.forrad && typeof d.S.forrad.mal === 'string') d.S.forrad.mal = avkodaLista(d.S.forrad.mal);   // kastar om trasig
  const rent = rensaTillstand(d.S, nytt(), Object.keys(KARAKTARER), STORLEK * RUTA - 1);
  avkodaNatur(N, d.natur);   // kastar utan att röra N om strängen är trasig
  S = rent;
}
// En sparning som inte går att läsa kopieras undan innan ett nytt spel skriver över den.
let gammalVarld = null;
{
  const t = lagra.las(NYCKEL);
  if (t) {
    try { laddaFran(t); } catch {
      lagra.skriv(`${NYCKEL}-gammal`, t);
      let v = null; try { v = JSON.parse(t).v; } catch { v = null; }
      gammalVarld = v === 1 ? 'Den gamla byvärlden kunde inte flyttas – ny öken skapad. En kopia finns kvar.'
        : 'Sparningen kunde inte läsas – ett nytt spel startade. En kopia finns kvar.';
      S = nytt(); nollstallNatur();
    }
  }
}
// Världens fukt = basfukten + alla oaser. Körs efter varje laddning och nollställning.
function aterstallFukt() { varld.fukt.set(varld.fuktBas); return tillampaOaser(varld, S.oaser); }
aterstallFukt();
let noter = []; try { noter = JSON.parse(lagra.las(NOTNYCKEL) || '[]'); } catch { noter = []; }
const sparaNoter = () => lagra.skriv(NOTNYCKEL, JSON.stringify(noter));

// ---------- Karta ----------
const canvas = $('#karta'), ritare = skapaRitare(canvas, varld, N), kam = skapaKamera();
kam.x = S.spelare.x; kam.y = S.spelare.y;
const uppd = lista => { for (const i of lista) ritare.uppdateraRuta(i); };

// Efterväxt och spridning fram till spelklockans nu, i högst 30 dygn och ett dygnsbyte i taget.
function tick() {
  const nu = spelNu();
  let fran = Math.max(S.senastTickMs, nu - MAX_IKAPP_DYGN * DYGN);
  while (fran < nu) {
    const dagsSlut = (Math.floor(fran / DYGN) + 1) * DYGN, till = Math.min(nu, dagsSlut);
    uppd(vaxa(N, varld, (till - fran) / DYGN));
    uppd(spendera(N, varld, S.forrad, (till - fran) / DYGN));
    const oas = spridOaser(N, varld, S.oaser, (till - fran) / DYGN);
    S.oasSpritt += oas.length * FPH.rutaM2; uppd(oas);
    if (till === dagsSlut) uppd(sprid(N, varld, dagsSlut / DYGN));
    fran = till;
  }
  S.senastTickMs = Math.max(S.senastTickMs, nu);
}

function gePoang(xp) {
  if (!(xp > 0)) return;
  S.livXp += xp;
  const r = laggTillXp(S, xp); S.level = r.level; S.xp = r.xp;
  if (r.levelUpp) toast(`Level ${S.level}! Livskraftens radie: ${radie(S.level)} m`);
}

// ---------- Pass: rundor, mellanrum och oaser ----------
// Ett pass är en importerad promenad eller en sammanhängande stund med simulatorn: en Map ruta → dag.
// När passet är slut köas dess insida och mellanrum, oaser nära rutten växer och högst en ny oas föds.
function avslutaPass(pass) {
  if (!pass || !pass.size) return { runda: 0, gap: 0, nyOas: false, nivaer: [] };
  const ko = koaPass(N, S.forrad, new Set(pass.keys()));
  const nivaer = hojNivaer(S.oaser, pass);   // före födseln: en nyfödd oas växer inte samma pass
  const ny = nyOas(N, S.oaser, pass);
  if (ny) S.oaser = [...S.oaser, ny];
  if (ny || nivaer.length) uppd(tillampaOaser(varld, S.oaser));
  return { ...ko, nyOas: !!ny, nivaer };
}
const livText = niva => `Oasen nådde nivå ${niva}: ${LIV[niva - 1].toLowerCase()}!`;
let simPass = null, simStillaSedan = 0;
function avslutaSimPass() {
  if (!simPass) return;
  const r = avslutaPass(simPass); simPass = null;
  if (r.nyOas) toast('En oas har bildats!');
  else if (r.nivaer.length) toast(livText(r.nivaer[r.nivaer.length - 1].niva));
}

// ---------- Simulerad förflyttning ----------
function forflytta(dx, dy, aktuellKmh, simMin) {
  const fs = FARDSATT[S.fardsatt], d = Math.hypot(dx, dy), max = STORLEK * RUTA - 1, dag = spelDag();
  if (d > 0) {
    const steg = Math.max(1, Math.ceil(d / 5));
    for (let k = 0; k < steg; k++) {
      const nx = S.spelare.x + dx / steg, ny = S.spelare.y + dy / steg;
      if (nx < 1 || ny < 1 || nx > max || ny > max) {
        S.spelare.x = Math.max(1, Math.min(max, nx)); S.spelare.y = Math.max(1, Math.min(max, ny));
        joy.x = joy.y = 0; flyttaKnopp(0, 0); toast('Öknens kant – världen är 10 × 10 km');
        break;
      }
      S.spelare.x = nx; S.spelare.y = ny;
      if (fs.livskraft) {
        if (!simPass) simPass = new Map();
        uppd(passera(N, varld, nx, ny, S.level, { flyttatM: d / steg, minuter: simMin / steg, dag, insamling: simPass }));
      }
    }
  } else if (fs.livskraft && simMin > 0) {
    uppd(passera(N, varld, S.spelare.x, S.spelare.y, S.level, { flyttatM: 0, minuter: simMin, dag }));
  }
  gePoang(xpForAvsnitt({ kmh: aktuellKmh, minuter: simMin, km: d / 1000, A: fs.A, skarmAv, level: S.level }));
  if (d > 0 && fs.livskraft) tjana(S.forrad, d / 1000, fs.A);
  S.stat.totalM += d;
  if (fs.A > 0 && d > 0) { S.stat.fysiskM += d; S.stat.fysiskMin += simMin; }
}

// ---------- Loop ----------
let senast = performance.now(), hudTid = 0, sparTid = 0, tickTid = 0;
function ram(nu) {
  const dt = Math.min(1, (nu - senast) / 1000); senast = nu;   // tappade bildrutor ska inte äta simulerad tid
  if (uppspelning) {
    kmh = 0; spelaUpp(nu);
  } else {
    const m = Math.min(1, Math.hypot(joy.x, joy.y)), simMin = dt / 60 * S.tidsfaktor;
    kmh = m * S.hastighet;
    const meter = kmh / 3.6 * dt * S.tidsfaktor;
    let dx = 0, dy = 0;
    if (meter > 0) { dx = joy.x / m * meter; dy = joy.y / m * meter; }   // kartan är låst mot norr: skärmled = världsled
    forflytta(dx, dy, kmh, simMin);
    if (kmh > 0) simStillaSedan = nu;
    else if (simPass && nu - simStillaSedan > 10000) avslutaSimPass();
  }
  if (nu - tickTid > 1000) { tickTid = nu; tick(); }
  if (boostEffekt) { boostEffekt.alfa -= dt * 1.2; if (boostEffekt.alfa <= 0) boostEffekt = null; }
  if (kam.folj) { kam.x = S.spelare.x; kam.y = S.spelare.y; }
  ritare.rita(kam, S.spelare, { visaRadie: S.visaRadie, radieM: radie(S.level), karaktar: S.karaktar, boostLage, boostEffekt,
    rutt: uppspelning ? uppspelning.rutt : null, oaser: S.oaser, tid: nu, kartlage, hemma: S.hemma, gronOpacitet: gronProcent / 100 });
  if (nu - hudTid > 200) { hudTid = nu; uppdateraHud(); }
  if (nu - sparTid > 10000 && !uppspelning) { sparTid = nu; spara(); }
  requestAnimationFrame(ram);
}

// ---------- HUD och säkerhetslås ----------
const LAGETEXT = { full: 'Full tillgång', begransad: 'Kartvy – avancerat kräver stopp', last: 'Låst över 8 km/h' };
let lage = 'full', ytaCache = 0, ytaTid = -Infinity;
function uppdateraHud() {
  const krav = levelKrav(S.level);
  $('#lvlnr').textContent = S.level;
  $('#xptext').textContent = `${Math.floor(S.xp)} / ${krav} XP`;
  $('#xpbar').style.width = `${Math.min(100, S.xp / krav * 100)}%`;
  if (performance.now() - ytaTid > 1000) { ytaTid = performance.now(); ytaCache = gronYtaM2(N); }
  const forradKvar = S.forrad.forrad >= FPH.rutaM2 ? ` · Förråd: ${formatYta(S.forrad.forrad)}` : '';
  $('#yta').textContent = `Grönt: ${formatYta(ytaCache)}${forradKvar}`;
  $('#fartchip').textContent = uppspelning ? 'Spelar upp promenad' : `${tal(kmh)} km/h · ${FARDSATT[S.fardsatt].namn}`;
  const Nb = nivaBonus(S.level), Sb = skarmAv && FARDSATT[S.fardsatt].A > 0 ? 0.25 : 0;
  $('#bonuschip').textContent = `Bonus +${tal((Nb + Sb) * 100, 1)} %${Sb ? ' (skärm av)' : ''}`;
  const ny = sakerhetslage(kmh);
  if (ny !== lage) {
    lage = ny; document.body.dataset.lage = lage;
    const c = $('#lagechip'); c.className = `chip ${lage}`; c.textContent = LAGETEXT[lage];
    if (lage !== 'full') {
      if (['statistik', 'karaktar', 'installningar', 'meny', 'importera'].includes(panelId())) stangPanel();
      if (boostLage) { boostLage = false; toast('Boost avbruten – kräver stillastående'); }
    }
    if (lage === 'last') stangKartmeny();   // fartspärren: inga inställningar över 8 km/h
  }
  const kvar = Math.max(0, Math.ceil((S.boostKlarVid - Date.now()) / 1000));
  $('#bBoost').textContent = kvar ? `${kvar} s` : boostLage ? 'Avbryt' : 'Boost';
  visaKartlage();
  uppdateraSkala();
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
    kam.x -= dx / kam.zoom; kam.y -= dy / kam.zoom; kam.folj = false;
  } else if (pek.size === 2) {
    flyttat = true;
    const [a, b] = [...pek.values()], d = Math.hypot(b.x - a.x, b.y - a.y);
    if (gest) kam.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, kam.zoom * d / gest.d));   // kartan är låst mot norr: ingen vridning
    gest = { d };
  }
});
const slapp = e => {
  if (pek.has(e.pointerId) && pek.size === 1 && !flyttat && boostLage) utforBoost(ritare.skarmTillVarld(e.clientX, e.clientY, kam));
  pek.delete(e.pointerId); gest = null;
};
canvas.addEventListener('pointerup', slapp); canvas.addEventListener('pointercancel', slapp);
canvas.addEventListener('wheel', e => { e.preventDefault(); kam.zoom = Math.max(0.15, Math.min(8, kam.zoom * Math.exp(-e.deltaY * 0.0015))); }, { passive: false });

// ---------- Kompass ----------
startaKompass($('#kompass'), $('#kompassRos'), toast);

// ---------- Kartläge: spelkarta, verklig karta (OpenStreetMap) eller blandat ----------
// Ett visningsval, inte speldata: sparas för sig och påverkar inga regler.
const KARTLAGEN = ['spel', 'verklig', 'blandat'];
const KARTKNAPP = { spel: 'Spel', verklig: 'Verklig', blandat: 'Blandat' };
const KARTTEXT = { spel: 'Spelkarta', verklig: 'Verklig karta', blandat: 'Blandat: verklig karta med grönskan' };
// Verklig karta hämtas först när spelaren har godkänt det, även om läget redan var valt i en äldre version.
let kartlage = lagra.las(KARTOKNYCKEL) && KARTLAGEN.includes(lagra.las(KARTNYCKEL)) ? lagra.las(KARTNYCKEL) : 'spel';
let gronProcent = Math.max(10, Math.min(100, Number(lagra.las(GRONNYCKEL)) || 85));
const kartmeny = $('#kartmeny'), kartKnapp = $('#bKarta'), gronReglage = $('#gronskaReglage'), gronText = $('#gronskaText');
gronReglage.value = gronProcent; gronText.textContent = `${gronProcent} %`;

// Visar det läge som faktiskt gäller (utan hemma alltid spelkartan) på knappen och i menyn.
function visaKartlage() {
  const visas = S.hemma ? kartlage : 'spel';
  if (kartKnapp.dataset.lage === visas) return;
  kartKnapp.dataset.lage = visas; kartKnapp.innerHTML = `Karta<br>${KARTKNAPP[visas]}`;
  kartKnapp.setAttribute('aria-label', `Karta: ${KARTTEXT[visas].toLowerCase()}`);
  for (const b of kartmeny.querySelectorAll('.kartval')) b.setAttribute('aria-pressed', b.dataset.lage === visas);
  gronReglage.disabled = visas !== 'blandat'; kartmeny.classList.toggle('av', visas !== 'blandat');
  $('#osmkalla').hidden = visas === 'spel';
}
async function valjKartlage(lage) {
  if (lage !== 'spel' && !S.hemma) { toast('Importera en promenad först, så vet spelet var den verkliga kartan ligger'); return; }
  if (lage !== 'spel' && !lagra.las(KARTOKNYCKEL)) {
    const svar = await dialog('Den verkliga kartan hämtas från OpenStreetMap. De får då din IP-adress och ser vilket område du tittar på, ofta där du bor. Dina promenader skickas inte.', ['Avbryt', 'Visa kartan']);
    if (svar !== 'Visa kartan') return;
    lagra.skriv(KARTOKNYCKEL, '1');
  }
  kartlage = lage; lagra.skriv(KARTNYCKEL, kartlage); visaKartlage();
}

// Kartmenyn: en smal list som Karta öppnar och stänger. Den stängs av sig själv 4 s efter
// senaste aktivitet i den. Tiden startas om vid varje rörelse, inte när fingret lyfts:
// telefoner skickar inte alltid den signalen från ett reglage.
const KARTMENY_MS = 4000;
let kartmenyTimer = 0;
const kartmenyOppen = () => kartmeny.classList.contains('oppen');
function aktivitetKartmeny() {
  if (!kartmenyOppen()) return;
  clearTimeout(kartmenyTimer); kartmenyTimer = setTimeout(stangKartmeny, KARTMENY_MS);
  kartmeny.classList.remove('raknar'); void kartmeny.offsetWidth; kartmeny.classList.add('raknar');   // linjen börjar om
}
function oppnaKartmeny() {
  kartmeny.classList.add('oppen'); kartmeny.inert = false; kartKnapp.setAttribute('aria-expanded', 'true');
  aktivitetKartmeny();
}
function stangKartmeny() {
  clearTimeout(kartmenyTimer);
  kartmeny.classList.remove('oppen', 'raknar'); kartmeny.inert = true; kartKnapp.setAttribute('aria-expanded', 'false');
}
kartKnapp.onclick = () => { if (kartmenyOppen()) stangKartmeny(); else oppnaKartmeny(); };
for (const b of kartmeny.querySelectorAll('.kartval')) b.onclick = () => valjKartlage(b.dataset.lage);
for (const t of ['pointerdown', 'pointermove', 'input', 'keydown']) kartmeny.addEventListener(t, aktivitetKartmeny);
kartmeny.addEventListener('keydown', e => { if (e.key === 'Escape') { stangKartmeny(); kartKnapp.focus(); } });
gronReglage.addEventListener('input', () => {   // sparas direkt: alla telefoner skickar inte 'change' när fingret släpper
  gronProcent = Number(gronReglage.value); gronText.textContent = `${gronProcent} %`; lagra.skriv(GRONNYCKEL, String(gronProcent));
});
canvas.addEventListener('pointerdown', () => { if (kartmenyOppen()) stangKartmeny(); });
// Listans överkant följer poängrutans underkant, som blir lägre när chipsen radbryts på smala skärmar.
const matHud = () => document.documentElement.style.setProperty('--hudb', `${Math.round($('#hud').getBoundingClientRect().bottom)}px`);
new ResizeObserver(matHud).observe($('#hud')); matHud();

// ---------- Helskärm ----------
const helskarmKnapp = $('#bHelskarm');
if (document.fullscreenEnabled) {
  helskarmKnapp.hidden = false;
  helskarmKnapp.onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => toast('Helskärm stöds inte här'));
  };
  document.addEventListener('fullscreenchange', () => {
    const pa = !!document.fullscreenElement;
    helskarmKnapp.setAttribute('aria-pressed', pa);
    const text = pa ? 'Lämna helskärm' : 'Helskärm';
    helskarmKnapp.title = text; helskarmKnapp.setAttribute('aria-label', text);
  });
}
const ZOOM_MIN = 0.15, ZOOM_MAX = 8;
const zooma = f => { kam.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, kam.zoom * f)); uppdateraSkala(); };
$('#bZoomIn').onclick = () => zooma(1.5);
$('#bZoomUt').onclick = () => zooma(1 / 1.5);

// Skalstock: fast längd, siffran följer varje zoomändring (se skalstock i regler.js).
let skalaZoom = 0;
function uppdateraSkala() {
  if (kam.zoom === skalaZoom) return;
  skalaZoom = kam.zoom;
  const { text, px } = skalstock(kam.zoom);
  $('#skalaText').textContent = text;
  $('#skalaStreck').style.width = `${px}px`;
  $('#bZoomIn').disabled = kam.zoom >= ZOOM_MAX; $('#bZoomUt').disabled = kam.zoom <= ZOOM_MIN;
}
$('#bCentrera').onclick = () => { kam.folj = true; };

// ---------- Boost ----------
$('#bBoost').onclick = () => {
  if (boostLage) { boostLage = false; return; }
  if (!kraverStopp('Boost') || uppspelning) return;
  if (Date.now() < S.boostKlarVid) { toast('Boosten laddar'); return; }
  boostLage = true; toast(`Tryck på kartan inom ${NPH.boostRackvidd} m`);
};
function utforBoost(p) {
  if (lage !== 'full') { boostLage = false; return; }
  const r = boost(N, varld, S.spelare, p, spelDag());
  if (!r) { toast(`Utom räckhåll (max ${NPH.boostRackvidd} m)`); return; }
  uppd(r); boostLage = false; S.boostKlarVid = Date.now() + NPH.boostLaddningS * 1000;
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
joyEl.addEventListener('pointerdown', e => { if (uppspelning) return; joyPek = e.pointerId; joyEl.setPointerCapture(e.pointerId); joyFran(e); });
joyEl.addEventListener('pointermove', e => { if (e.pointerId === joyPek) joyFran(e); });
const joySlapp = e => {
  if (e.pointerId !== joyPek) return; joyPek = null;
  if (!farthallare) { joy.x = joy.y = 0; flyttaKnopp(0, 0); }
};
joyEl.addEventListener('pointerup', joySlapp); joyEl.addEventListener('pointercancel', joySlapp);

const fardsattVal = (valt, utanFlyg = false) => Object.entries(FARDSATT).filter(([id]) => !utanFlyg || id !== 'flyg')
  .map(([id, f]) => `<option value="${id}" ${id === valt ? 'selected' : ''}>${esc(f.namn)} – ${f.A === 1 ? 'XP 100 %' : f.A > 0 ? 'XP 25 %' : 'ingen XP'}</option>`).join('');
const valj = $('#fardsatt');
valj.innerHTML = fardsattVal(S.fardsatt);
const hast = $('#hast');
function visaHast() { $('#hastut').textContent = `${tal(S.hastighet)} km/h`; hast.value = S.hastighet; }
function satHastMax() { hast.max = S.fardsatt === 'flyg' ? 900 : S.fardsatt === 'tag' ? 250 : 120; }
valj.onchange = () => { S.fardsatt = valj.value; S.hastighet = FARDSATT[S.fardsatt].kmh; satHastMax(); visaHast(); };
hast.oninput = () => { S.hastighet = +hast.value; $('#hastut').textContent = `${tal(S.hastighet)} km/h`; };
document.querySelectorAll('[data-tid]').forEach(b => b.onclick = () => {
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
$('#bDygn').onclick = () => { avslutaSimPass(); S.dagOffsetMs += DYGN; tick(); spara(); toast('Ett dygn har gått i öknen'); };
$('#bSimFall').onclick = () => {
  const sim = $('#sim'), stangd = sim.classList.toggle('stangd');
  $('#bSimFall').textContent = stangd ? 'Visa' : 'Dölj'; $('#bSimFall').setAttribute('aria-expanded', !stangd);
  matSim();
};
const matSim = () => document.documentElement.style.setProperty('--simh', `${$('#sim').offsetHeight}px`);
new ResizeObserver(matSim).observe($('#sim'));

// ---------- Importera promenad (GPX) ----------
const filval = $('#gpxfil');
let importFardsatt = 'gang';
function visaImport() {
  if (uppspelning) { toast('En promenad spelas redan upp'); return; }
  const el = oppnaPanel('importera', 'Importera promenad', `
    <p>Gå din promenad med mobilen i fickan och Samsung Health igång. Väl hemma hämtar du rutten hit, och öknen grönskar där du gick.</p>
    <h3>Så exporterar du från Samsung Health</h3>
    <p class="liten">Öppna Samsung Health → Träning → välj passet → menyn (⋮) → <b>Exportera som GPX-fil</b>. Spara filen och välj den här. Fungerar för gång, vandring och cykling.</p>
    <h3>Färdsätt</h3><select id="impFs" aria-label="Färdsätt för promenaden">${fardsattVal(importFardsatt, true)}</select>
    <p class="liten">Första promenaden bestämmer var du bor: dess startpunkt hamnar mitt i öknen. Samma fil kan bara importeras en gång.</p>
    <div class="knappar"><button id="impVal" style="background:var(--liv);color:#fff">Välj GPX-fil</button></div>`);
  el.querySelector('#impFs').onchange = e => { importFardsatt = e.target.value; };
  el.querySelector('#impVal').onclick = () => { filval.value = ''; filval.click(); };
}
filval.onchange = async () => {
  const fil = filval.files && filval.files[0]; if (!fil) return;
  if (fil.size > 30 * 1024 * 1024) { dialog('Filen är större än 30 MB och ser inte ut som en promenad. Välj en GPX-fil från Samsung Health.'); return; }
  let text;
  try { text = await fil.text(); } catch { dialog('Filen kunde inte läsas.'); return; }
  importera(text);
};

function importera(text) {
  let pkt;
  try { pkt = lasGpx(text); } catch (e) { dialog(`${e.message}. Välj en GPX-fil som exporterats från Samsung Health.`); return; }
  const id = promenadId(pkt);
  if (S.importerade.includes(id)) { dialog('Den här promenaden är redan importerad. Naturen har redan fått den.'); return; }
  const hemma = S.hemma || grovHemma(pkt[0]);
  const { pts, utanfor } = tillVarld(pkt, hemma, MITT, MITT);
  const segs = segment(pts);
  if (!segs.length) { dialog('Rutten innehåller ingen rörelse inom öknen.'); return; }
  S.hemma = hemma;
  S.importerade = [...S.importerade, id].slice(-500);
  stangPanel(); boostLage = false; joy.x = joy.y = 0; flyttaKnopp(0, 0);
  S.spelare = { x: pts[0].x, y: pts[0].y }; kam.folj = true;
  uppspelning = { segs, k: 0, start: performance.now(), fs: importFardsatt, rutt: [{ x: pts[0].x, y: pts[0].y }],
    fore: { level: S.level, yta: gronYtaM2(N), st: raknaStadier(N) }, xp: 0, km: 0, rorelseMin: 0, pausMin: 0, utanfor,
    ruttRutor: new Map() };
  avslutaSimPass();
}

// Spelar upp alla segment på ca 6 s; varje segment påverkar naturen och ger XP som en riktig promenad.
function spelaUpp(nu) {
  const u = uppspelning, fs = FARDSATT[u.fs];
  const mal = Math.ceil(u.segs.length * Math.min(1, (nu - u.start) / UPPSPELNING_MS));
  for (; u.k < mal; u.k++) {
    const g = u.segs[u.k], dag = lokalDag(g.t);
    if (g.paus) {
      if (fs.livskraft) uppd(passera(N, varld, g.x0 + g.dx, g.y0 + g.dy, S.level, { flyttatM: 0, minuter: g.minuter, dag }));
      u.pausMin += g.minuter;
    } else {
      if (fs.livskraft) {
        const steg = Math.max(1, Math.ceil(g.km * 1000 / 5));
        for (let s = 1; s <= steg; s++) {
          uppd(passera(N, varld, g.x0 + g.dx * s / steg, g.y0 + g.dy * s / steg, S.level,
            { flyttatM: g.km * 1000 / steg, minuter: g.minuter / steg, dag, insamling: u.ruttRutor }));
        }
      }
      const xp = xpForAvsnitt({ kmh: g.kmh, minuter: g.minuter, km: g.km, A: fs.A, skarmAv: true, level: S.level });
      u.xp += xp; gePoang(xp);
      u.km += g.km; u.rorelseMin += g.minuter;
      S.stat.totalM += g.km * 1000;
      if (fs.A > 0) { S.stat.fysiskM += g.km * 1000; S.stat.fysiskMin += g.minuter; }
    }
    S.spelare = { x: g.x0 + g.dx, y: g.y0 + g.dy };
    u.rutt.push({ ...S.spelare });
  }
  if (u.k >= u.segs.length) {
    uppspelning = null;
    u.forrad = fs.livskraft ? tjana(S.forrad, u.km, fs.A) : 0;
    u.pass = avslutaPass(u.ruttRutor);
    spara(); visaSammanfattning(u);
  }
}

function visaSammanfattning(u) {
  const st = raknaStadier(N), yta = gronYtaM2(N), tid = m => `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`;
  const rader = [
    ['Sträcka', `${tal(u.km, 2)} km`], ['Rörelsetid', tid(u.rorelseMin)], ['Pauser', tid(u.pausMin)],
    ['XP (med säkerhetsbonus 25 %)', tal(u.xp, 0)], ['Level', u.fore.level === S.level ? `${S.level}` : `${u.fore.level} → ${S.level}`],
    ['Ny grön yta', formatYta(Math.max(0, yta - u.fore.yta))], ['Grönt totalt', formatYta(yta)],
    ...STADIER.slice(1).map((namn, k) => { const d = st[k + 1] - u.fore.st[k + 1]; return [namn, `${st[k + 1]} rutor (${d < 0 ? '−' : '+'}${Math.abs(d)})`]; }),
  ];
  rader.push(['Förråd intjänat', formatYta(u.forrad)]);
  if (u.pass.runda) rader.push(['Rundan', `${formatYta(u.pass.runda)} väntar`]);
  if (u.pass.gap) rader.push(['Mellanrum', `${formatYta(u.pass.gap)} väntar`]);
  if (u.pass.nyOas) rader.push(['Ny oas!', 'Marken runt den blir fuktigare']);
  for (const { niva } of u.pass.nivaer) rader.push([`Oasen nådde nivå ${niva}`, `${LIV[niva - 1].toLowerCase()}!`]);
  if (u.utanfor) rader.push(['Punkter utanför öknen', `${u.utanfor}`]);
  oppnaPanel('sammanfattning', 'Promenaden är hemma', `
    <table>${rader.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="n">${esc(b)}</td></tr>`).join('')}</table>
    <p class="liten">Förrådet sprids ut under de närmaste dygnen: först inne i dina rundor, sedan i smala mellanrum mellan spår och sist längs fuktig mark. Gå samma väg andra dagar så blir gräset buskar och till sist träd.</p>`);
}

// ---------- Paneler ----------
const PHTAG = '<span class="ph">platshållare</span>';
function visaMeny() {
  const k = lage === 'full';
  const el = oppnaPanel('meny', 'Meny', `<div class="lista">
    <button data-p="importera" ${k ? '' : 'disabled'}>Importera promenad${k ? '' : ' – kräver stopp'}</button>
    <button data-p="statistik" ${k ? '' : 'disabled'}>Statistik${k ? '' : ' – kräver stopp'}</button>
    <button data-p="karaktar" ${k ? '' : 'disabled'}>Byt karaktär${k ? '' : ' – kräver stopp'}</button>
    <button data-p="installningar" ${k ? '' : 'disabled'}>Inställningar och sparning${k ? '' : ' – kräver stopp'}</button>
    <button data-p="regler">Regler och platshållare</button>
    <button data-p="om">Om prototypen</button></div>`);
  el.onclick = e => { const b = e.target.closest('[data-p]'); if (b) PANELER[b.dataset.p](); };
}
$('#bMeny').onclick = visaMeny;
$('#bImport').onclick = () => PANELER.importera();

function visaStatistik() {
  const st = raknaStadier(N);
  const rader = [
    ['Total färdsträcka', `${tal(S.stat.totalM / 1000, 2)} km`],
    ['Fysisk förflyttning', `${tal(S.stat.fysiskM / 1000, 2)} km`],
    ['Fysisk förflyttningstid', `${Math.floor(S.stat.fysiskMin / 60)} h ${Math.round(S.stat.fysiskMin % 60)} min`],
    ['Livstids-XP', tal(S.livXp, 1)], ['Level', S.level], ['Nivåbonus', `${tal(nivaBonus(S.level) * 100, 1)} %`],
    ['Grönlagd yta', formatYta(gronYtaM2(N))],
    ...STADIER.slice(1).map((namn, k) => [namn, `${st[k + 1]} rutor`]),
    ['Förråd kvar att sprida', formatYta(S.forrad.forrad)],
    ['Spritt i rundor', formatYta(S.forrad.spenderat.runda)], ['Spritt i mellanrum', formatYta(S.forrad.spenderat.gap)],
    ['Spritt längs fukt', formatYta(S.forrad.spenderat.fukt)], ['Spritt av oaser', formatYta(S.oasSpritt)],
    ['Oaser', S.oaser.length], ...S.oaser.map((o, k) => [`Oas ${k + 1}`, `nivå ${o.niva} (${LIV[o.niva - 1].toLowerCase()})`]),
    ['Importerade promenader', S.importerade.length], ['Hemma satt', S.hemma ? 'Ja' : 'Nej, sätts av första importen'],
    ['Livskraftens radie', `${radie(S.level)} m`],
  ];
  oppnaPanel('statistik', 'Statistik', `<table>${rader.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="n">${esc(b)}</td></tr>`).join('')}</table>
    <p class="liten">Radien är en ${PHTAG}. Geografiska upptäckter och milstolpar är inte utformade ännu.</p>`);
}

function visaKaraktar(forsta = false) {
  const el = oppnaPanel('karaktar', forsta ? 'Välkommen' : 'Välj karaktär', `
    ${forsta ? `<p>Du är en livskraft i en öken på 10 × 10 km. Där du går grönskar sanden: först gräs, sedan buskar och blommor, till sist träd. Allt är en <b>prototyp</b> för att utvärdera reglerna.</p>
    <p class="liten">Gå en promenad med Samsung Health och importera den efteråt via <b>Import</b>. Du kan också styra med simulatorn nederst. Skriv synpunkter med den gula knappen <b>Anteckning</b>.</p>
    <div class="knappar"><button id="vImport">Importera promenad</button></div><h3>Välj din karaktär</h3>` : `<p class="liten">Karaktären påverkar bara utseendet. ${PHTAG} – fullmånebyte är inte utformat.</p>`}
    <div class="lista">${Object.entries(KARAKTARER).map(([id, k]) => `<button class="val" data-k="${id}" aria-pressed="${S.karaktar === id}"><canvas width="96" height="96" data-k="${id}"></canvas>${esc(k.namn)}</button>`).join('')}</div>`,
  { stang: !forsta });
  el.querySelectorAll('canvas').forEach(c => { const x = c.getContext('2d'); x.translate(48, 52); ritaFigur(x, c.dataset.k, 2.4, false); });
  el.onclick = e => {
    if (e.target.closest('#vImport')) { if (!S.karaktar) S.karaktar = 'vandrare'; visaImport(); return; }
    const b = e.target.closest('[data-k]'); if (!b) return;
    S.karaktar = b.dataset.k; spara(); stangPanel();
    toast(`Du är nu ${KARAKTARER[S.karaktar].namn.toLowerCase()}`);
  };
}

function uppdateraKontroller() {
  valj.value = S.fardsatt; satHastMax(); visaHast();
  document.querySelectorAll('[data-tid]').forEach(x => x.setAttribute('aria-pressed', +x.dataset.tid === S.tidsfaktor));
}

function visaInstallningar() {
  const el = oppnaPanel('installningar', 'Inställningar', `
    <div class="knappar"><button id="iRadie" aria-pressed="${S.visaRadie}">Visa livskraftsradie</button></div>
    <h3>Exportera</h3><p class="liten">Kopiera texten och spara den utanför telefonens webbläsare. Den innehåller var i verkligheten din öken ligger och när du har gått. Ta bort platsen om du ska visa texten för någon.</p>
    <div class="knappar"><button id="iUtanPlats" aria-pressed="false">Ta bort platsen</button></div>
    <textarea id="iExport" readonly></textarea><div class="knappar"><button id="iKopiera">Kopiera</button></div>
    <h3>Importera</h3><textarea id="iImport" placeholder="Klistra in en export här"></textarea>
    <div class="knappar"><button id="iImportera">Importera</button></div>
    <h3>Börja om</h3><div class="knappar"><button id="iNoll" style="background:var(--las);color:#fff">Nollställ spelet</button></div>
    <p class="liten">Anteckningarna sparas separat och påverkas inte.</p>`);
  el.querySelector('#iExport').value = sparData();
  el.querySelector('#iRadie').onclick = e => { S.visaRadie = !S.visaRadie; e.target.setAttribute('aria-pressed', S.visaRadie); };
  el.querySelector('#iUtanPlats').onclick = e => {
    const utan = e.target.getAttribute('aria-pressed') !== 'true';
    e.target.setAttribute('aria-pressed', utan);
    el.querySelector('#iExport').value = utan ? sparData(utanPlats(S)) : sparData();
  };
  el.querySelector('#iKopiera').onclick = () => kopiera(el.querySelector('#iExport'));
  el.querySelector('#iImportera').onclick = () => {
    try { laddaFran(el.querySelector('#iImport').value.trim()); simPass = null; aterstallFukt(); ritare.uppdateraAlla(); uppdateraKontroller(); tick(); spara(); stangPanel(); toast('Import klar'); }
    catch { dialog('Texten kunde inte läsas som en export från prototypen.'); }
  };
  el.querySelector('#iNoll').onclick = async () => {
    if (await dialog('Nollställa level, XP, hemmet och hela den gröna öknen? Det går inte att ångra om du inte har en export.', ['Avbryt', 'Nollställ']) !== 'Nollställ') return;
    lagra.tabort(`${NYCKEL}-gammal`);
    S = nytt(); nollstallNatur(); simPass = null; aterstallFukt(); ritare.uppdateraAlla(); uppdateraKontroller(); spara(); kam.folj = true; visaKaraktar(true);
  };
}

function visaRegler() {
  oppnaPanel('regler', 'Regler och platshållare', `
    <h3>XP (godkänt, Del 02–03)</h3>
    <table><tr><th>Hastighet</th><th class="n">XP/min</th><th class="n">XP/km</th><th class="n">Tak</th></tr>
    ${XP_TABELL.map((r, i) => `<tr><td>${['Till 6 km/h', '6–12 km/h', 'Över 12 km/h'][i]}</td><td class="n">${r.a}</td><td class="n">${r.b}</td><td class="n">${r.v} km/h</td></tr>`).join('')}</table>
    <p class="liten">XP = (a × t + b × min(d, v × t / 60)) × A × (1 + S + N). Levelkrav round(250 × L^0,8). Importerade promenader har alltid säkerhetsbonus 25 % (mobilen i fickan). Pauser under 1 km/h ger ingen XP.</p>
    <h3>Säkerhet (godkänt, Del 04)</h3>
    <table><tr><td>0–1 km/h</td><td>Full tillgång</td></tr><tr><td>1–8 km/h</td><td>Karta och grundinfo</td></tr><tr><td>Över 8 km/h</td><td>Låst interaktion</td></tr></table>
    <h3>Öknens växtlighet ${PHTAG}</h3>
    <table>
      <tr><td>Tak per besöksdag</td><td class="n">1 dag: gräs · 2 dagar: buskar · 3+: träd</td></tr>
      <tr><td>Efterväxt</td><td class="n">puls ${NPH.pulsVidBesok}, halveras var ${NPH.halveringDygn}:e dygn</td></tr>
      <tr><td>Grannbonus</td><td class="n">+${NPH.grannBonus * 100} % per väckt granne</td></tr>
      <tr><td>Gränser (växt)</td><td class="n">gräs ${NPH.gransGras}, buskar ${NPH.gransBuske}, träd ${NPH.gransTrad}, × (${NPH.fuktSkala[0]} − ${NPH.fuktSkala[1]} × fukt) ± ${NPH.slump * 100} %</td></tr>
      <tr><td>Träd kräver</td><td class="n">${NPH.tradGrannar} grannar med buskar</td></tr>
      <tr><td>Spridning</td><td class="n">${tal(NPH.spridChansBas * 100, 0)}–${tal((NPH.spridChansBas + NPH.spridChansFukt) * 100, 0)} % chans per dygn, max ${NPH.spridMaxRutor} rutor, bara gräs</td></tr>
      <tr><td>Stillastående</td><td class="n">${NPH.stillaPerMin}/min, tak ${NPH.stillaTak}, väcker aldrig</td></tr>
      <tr><td>Livskraftens radie</td><td class="n">${NPH.radieBas} m + ${NPH.radiePerLevel} m/level, max ${NPH.radieMax} m</td></tr>
      <tr><td>Boost</td><td class="n">${NPH.boostRackvidd} m räckvidd, ${NPH.boostRadie} m radie, ${NPH.boostLaddningS} s laddning</td></tr>
      <tr><td>Ikapp-växt när appen varit stängd</td><td class="n">högst ${MAX_IKAPP_DYGN} dygn</td></tr>
      <tr><td>Förråd</td><td class="n">${formatYta(FPH.forradPerKm)} per km × A, hälften sprids per dygn</td></tr>
      <tr><td>Förrådet sprids</td><td class="n">1) rundornas insida 2) mellanrum ≤ ${FPH.gapMaxRutor} rutor 3) fuktigast mark, bara gräs</td></tr>
      <tr><td>Oas föds</td><td class="n">plats med ${OPH.besok} besöksdagar, högst en per km², minst ${OPH.avstandM} m isär, högst en per promenad</td></tr>
      <tr><td>Oasen växer</td><td class="n">+1 nivå per ny dag du går inom ${OPH.naraM} m, nivå 1–${OPH.maxNiva}: ${LIV.join(', ').toLowerCase()}</td></tr>
      <tr><td>Oasens grönska</td><td class="n">${OPH.klickM2.map(formatYta).join(' / ')} per nivå, sprids under ett dygn, fukt inom ${OPH.radieM[0]}–${OPH.radieM[4]} m</td></tr>
      <tr><td>Rutstorlek</td><td class="n">${RUTA} × ${RUTA} m, ${STORLEK} × ${STORLEK} rutor</td></tr>
    </table>
    <h3>Marktyper i öknen</h3><p class="liten">${MARK_NAMN.join(', ')}. Fåror och saltsänkor är fuktigare och grönskar lättare.</p>`);
}

function visaOm() {
  oppnaPanel('om', 'Om prototypen', `
    <p>En slängbar prototyp för att känna på reglerna i Spelbeskrivning v0.1 – inte första versionen av spelet.</p>
    <h3>Så är det tänkt</h3>
    <p>Du går med mobilen i fickan och Samsung Health igång. Hemma exporterar du passet som GPX-fil och importerar det här. Promenaden spelas upp, öknen grönskar där du gick och du ser vad den gav.</p>
    <h3>Simulatorn</h3>
    <p>Joysticken, färdsätt, 10×/60× tid och <b>+1 dygn</b> finns för att prova reglerna utan att gå. <b>Farthållare</b> + <b>Skärm av</b> ger säkerhetsbonusen.</p>
    <h3>Inte med</h3>
    <p>Aktivitetsigenkänning, bakgrundsregistrering, riktig karta, arter och fullmånebyte. En webbsida kan inte spåra i bakgrunden, därför GPX-import.</p>
    <h3>Data</h3><p>Spelet och dina promenader sparas bara i den här webbläsaren. Använd Exportera för att spara utanför. Om du väljer Verklig eller Blandat hämtas kartan från OpenStreetMap, som då får din IP-adress och ser vilket område du tittar på.</p>`);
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
  importera: () => kraverStopp('Import') && visaImport(),
  statistik: () => kraverStopp('Statistik') && visaStatistik(),
  karaktar: () => kraverStopp('Karaktärsbyte') && visaKaraktar(),
  installningar: () => { if (uppspelning) { toast('Vänta tills promenaden spelats upp'); return; } if (kraverStopp('Inställningar')) visaInstallningar(); },
  regler: visaRegler, om: visaOm,
};

// ---------- Start ----------
tick();   // naturen växer ikapp för tiden appen var stängd
uppdateraKontroller();
addEventListener('visibilitychange', () => { if (document.hidden && !uppspelning) spara(); });
addEventListener('pagehide', () => { if (!uppspelning) spara(); });
matSim(); uppdateraHud();
if (gammalVarld) { spara(); toast(gammalVarld, 5000); }
if (!S.karaktar) visaKaraktar(true);
requestAnimationFrame(ram);
}
