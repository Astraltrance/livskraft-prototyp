// Gles sparning av naturlagret: bara påverkade rutor, som base64.
// Format: version (1 byte), antal (varint), sedan per ruta i stigande ordning:
// indexdelta (varint), stadium, ceil(vaxt×16) (varint), round(puls×200) (1 byte),
// besok, avstand, dag (2 byte).
const VERSION = 1;

function paverkad(N, i) {
  return N.vaxt[i] > 0 || N.puls[i] > 0 || N.besok[i] > 0 || N.stadium[i] > 0 || N.avstand[i] !== 255;
}

export function kodaNatur(N) {
  const b = [];
  const varint = v => { while (v >= 128) { b.push((v & 127) | 128); v = Math.floor(v / 128); } b.push(v); };
  const index = [];
  for (let i = 0; i < N.stadium.length; i++) if (paverkad(N, i)) index.push(i);
  b.push(VERSION);
  varint(index.length);
  let forra = 0;
  for (const i of index) {
    varint(i - forra); forra = i;
    b.push(N.stadium[i]);
    varint(Math.ceil(N.vaxt[i] * 16 - 1e-6)); // uppåt: växt får aldrig krympa vid laddning
    b.push(Math.min(255, Math.round(N.puls[i] * 200)), N.besok[i], N.avstand[i], N.dag[i] & 255, N.dag[i] >>> 8);
  }
  let s = '';
  const bytes = Uint8Array.from(b);
  for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000));
  return btoa(s);
}

// Avkodar till temporära listor först, så att en trasig sträng kastar utan att ändra N.
export function avkodaNatur(N, s) {
  const rad = atob(String(s));
  let p = 0;
  const byte = () => { if (p >= rad.length) throw new Error('Trasig sparning'); return rad.charCodeAt(p++); };
  const varint = () => { let v = 0, m = 1, c; do { c = byte(); v += (c & 127) * m; m *= 128; } while (c & 128 && m < 2 ** 35); return v; };
  if (byte() !== VERSION) throw new Error('Okänd version av sparningen');
  const antal = varint(), ANTAL = N.stadium.length, rutor = [];
  let i = 0;
  for (let k = 0; k < antal; k++) {
    i += varint();
    const r = { i, st: byte(), vaxt: varint() / 16, puls: byte() / 200, besok: byte(), avstand: byte(), dag: byte() | (byte() << 8) };
    if (i >= ANTAL || r.st > 3) throw new Error('Trasig sparning');
    rutor.push(r);
  }
  N.vaxt.fill(0); N.puls.fill(0); N.besok.fill(0); N.dag.fill(0); N.avstand.fill(255); N.stadium.fill(0); N.aktiva.clear();
  for (const r of rutor) {
    N.stadium[r.i] = r.st; N.vaxt[r.i] = r.vaxt; N.puls[r.i] = r.puls;
    N.besok[r.i] = r.besok; N.avstand[r.i] = r.avstand; N.dag[r.i] = r.dag;
    if (r.puls > 0) N.aktiva.add(r.i);
  }
}
