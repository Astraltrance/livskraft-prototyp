// Kör med: node --test tests/integritet.test.mjs (Node 22 eller senare)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { grovHemma, utanPlats, latLonTillVarld } from '../js/gpx.js';

const las = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('världens mitt avslöjar inte startpunkten', () => {
  const a = grovHemma({ lat: 10.123456, lon: 20.123456 }), b = grovHemma({ lat: 10.1215, lon: 20.1212 });
  assert.deepEqual(a, b);   // grannar får samma mitt
  assert.deepEqual(a, { lat: 10.12, lon: 20.12 });
});

test('startpunkten hamnar nära mitten så att promenaden får plats i öknen', () => {
  for (const [lat, lon] of [[59.12999, 17.0099], [0.0049, 0.0099], [-33.8651, 151.2099], [68.9951, -20.9901]]) {
    const p = latLonTillVarld(lat, lon, grovHemma({ lat, lon }), 5000);
    assert.ok(Math.hypot(p.x - 5000, p.y - 5000) < 1300);
  }
});

test('export för delning saknar plats och promenadtider men behåller spelet', () => {
  const S = { level: 7, xp: 3, hemma: { lat: 1, lon: 2 }, importerade: ['2026-01-01'] };
  assert.deepEqual(utanPlats(S), { level: 7, xp: 3, hemma: null, importerade: [] });
  assert.ok(S.hemma);   // originalet är orört
});

test('sidan laddar inget från andra än OpenStreetMap', () => {
  const html = las('index.html'), csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.deepEqual(csp.match(/https:[^ ;]+/g), ['https://tile.openstreetmap.org']);
  assert.doesNotMatch(html, /<(link|script)\b[^>]*https?:/);
});
