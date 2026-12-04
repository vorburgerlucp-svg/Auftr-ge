// Zwei-Wochen-Ansicht des Einsatzplans (Paket 3): Raster, Heute-Markierung, Ferien, Farben, Kollegen, keine KI-Aufrufe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const quelle = readFileSync(new URL('../monteur-wochenplan.js', import.meta.url), 'utf8');
const ctx = vm.createContext({ escapeHtml: v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])) });
vm.runInContext(quelle + '\nthis.api = { wpIso, wpFarbe, wpZweiWochen, wpTagModell, wpLegende, wpRasterHtml, wpLegendeHtml };', ctx);
const { wpIso, wpFarbe, wpZweiWochen, wpTagModell, wpLegende, wpRasterHtml } = ctx.api;

const montag = new Date(2026, 11, 7); // Montag 07.12.2026
const baustellen = [
  { id: 1, name: 'Baustelle Nord', farbeHex: '#4b9fe8', startzeit: '07:30' },
  { id: 2, name: 'Baustelle Süd', farbeHex: null },
];
const plan = {
  '2026-12-07': {
    'ma5_2026-12-07': { maId: 5, bsId: 1, farbeHex: '#4b9fe8', startzeit: '08:00' },
    'ma6_2026-12-07': { maId: 6, bsId: 1, farbeHex: '#4b9fe8' },
  },
  '2026-12-08': { 'status_ma5': { maId: 5, status: 'Ferien', farbeHex: '#e8b84b' } },
  '2026-12-14': { 'ma5_2026-12-14': { maId: 5, bsId: 2, siteName: 'Baustelle Süd' } },
};

test('zwei Reihen à sieben Tage, Montag bis Sonntag, zweite Reihe beginnt mit der Folgewoche', () => {
  const reihen = wpZweiWochen(montag, '2026-12-09');
  assert.equal(reihen.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(reihen[0].map(t => t.ds))), ['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13']);
  assert.deepEqual(JSON.parse(JSON.stringify(reihen[1].map(t => t.ds))), ['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20']);
});

test('genau ein Tag ist heute markiert, Wochenende ist als solches erkennbar', () => {
  const reihen = wpZweiWochen(montag, '2026-12-09');
  const alle = reihen.flat();
  assert.deepEqual(JSON.parse(JSON.stringify(alle.filter(t => t.heute).map(t => t.ds))), ['2026-12-09']);
  assert.deepEqual(JSON.parse(JSON.stringify(alle.filter(t => t.wochenende).map(t => t.ds))), ['2026-12-12','2026-12-13','2026-12-19','2026-12-20']);
});

test('Monatsgrenze wird korrekt überschritten (Lokalzeit, keine Zeitzonenverschiebung)', () => {
  const reihen = wpZweiWochen(new Date(2026, 11, 28), '2026-12-28');
  assert.equal(reihen[1][6].ds, '2027-01-10'); // Mo 28.12. + 13 Tage
  assert.equal(wpIso(new Date(2027, 0, 3)), '2027-01-03');
});

test('Baustelle: Name und Farbe; Kollegen auf derselben Baustelle, eigene Person ausgenommen', () => {
  const m = wpTagModell(plan, 5, '2026-12-07', baustellen);
  assert.equal(m.typ, 'baustelle');
  assert.equal(m.titel, 'Baustelle Nord');
  assert.equal(m.farbe, '#4b9fe8');
  assert.equal(m.bsId, 1);
  assert.equal(m.startzeit, '08:00');
  assert.deepEqual(JSON.parse(JSON.stringify(m.kollegen)), ['6']);
});

test('Freigegebene Ferien werden als Abwesenheit mit Farbe angezeigt', () => {
  const m = wpTagModell(plan, 5, '2026-12-08', baustellen);
  assert.equal(m.typ, 'abwesenheit');
  assert.equal(m.titel, 'Ferien');
  assert.equal(m.farbe, '#e8b84b');
  assert.equal(m.bsId, null);
});

test('Tag ohne Eintrag ist frei; Baustelle ohne Stammdaten nutzt Plantext und feste Palettenfarbe', () => {
  assert.equal(wpTagModell(plan, 5, '2026-12-10', baustellen).typ, 'frei');
  const m = wpTagModell(plan, 5, '2026-12-14', baustellen);
  assert.equal(m.titel, 'Baustelle Süd');
  assert.equal(m.farbe, wpFarbe(2, null));
  assert.equal(m.bsId, 2);
});

test('Farbe je Baustelle ist stabil; vorhandene Farbe gewinnt', () => {
  assert.equal(wpFarbe(3, '#123456'), '#123456');
  assert.equal(wpFarbe(3, null), wpFarbe(3, null));
  assert.match(wpFarbe(3, null), /^#[0-9a-f]{6}$/);
});

test('Legende enthält jede Baustelle der zwei Wochen einmal', () => {
  const reihen = wpZweiWochen(montag, '2026-12-09');
  const legende = wpLegende(reihen, 5, plan, baustellen);
  assert.deepEqual(JSON.parse(JSON.stringify(legende.map(l => l.name))), ['Baustelle Nord', 'Ferien / Abwesenheit', 'Baustelle Süd']);
});

test('Raster-HTML: 14 Zellen, Heute-Klasse, Tagesdetail-Aufruf, Ferien-Symbol', () => {
  const reihen = wpZweiWochen(montag, '2026-12-09');
  const html = wpRasterHtml(reihen, 5, plan, baustellen, '2026-12-09');
  assert.equal((html.match(/class="wp-cell[ "]/g) || []).length, 14);
  assert.equal((html.match(/wp-reihe/g) || []).length, 2);
  assert.equal((html.match(/ today/g) || []).length, 1);
  assert.match(html, /onclick="wpTagDetail\('2026-12-08'\)"/);
  assert.match(html, /🌴/);
});

test('Ansicht ist reine Darstellung: keine KI-, Netz- oder Modellaufrufe im Modul', () => {
  assert.doesNotMatch(quelle, /fetch\(|kiAgent|ki-agent|XMLHttpRequest|sendBeacon/);
});
