import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const zelle = (z, datum) => z.find(c => c.datum === datum);
const { baueWochenmatrix, kalenderwoche, wochenbeginn, farbeFuer } = require('../office-wochenmatrix.js');

const monteure = [{ id: 'm2', name: 'Berta' }, { id: 'm1', name: 'Anna' }, { id: 'm3', name: 'Carl', standort: 'Nord' }];
const baustellen = [{ id: 'b1', name: 'Alpha Bau' }, { id: 'b2', name: 'Beispiel Hof' }];

test('Kalenderwoche nach ISO: 1. Dezember 2026 ist Dienstag der KW 49', () => {
  assert.deepEqual(kalenderwoche('2026-12-01'), { jahr: 2026, kw: 49 });
  assert.equal(wochenbeginn('2026-12-02'), '2026-11-30');
  assert.deepEqual(kalenderwoche('2027-01-04'), { jahr: 2027, kw: 1 });
});

test('Raster: Mo–Fr standardmäßig, Samstag und Sonntag nur auf Wunsch', () => {
  assert.equal(baueWochenmatrix({ von: '2026-12-02', monteure, baustellen }).tage.length, 5);
  const mit = baueWochenmatrix({ von: '2026-12-02', monteure, baustellen, mitWochenende: true });
  assert.equal(mit.tage.length, 7);
  assert.equal(mit.tage[6].wochentag, 'So');
});

test('Zeilen alphabetisch, Monteure ohne Einsatz bleiben sichtbar (frei)', () => {
  const m = baueWochenmatrix({ von: '2026-12-02', monteure, baustellen });
  assert.deepEqual(m.zeilen.map(z => z.monteur.name), ['Anna', 'Berta', 'Carl']);
  assert.equal(m.zeilen[0].zellen[0].status, 'frei');
});

test('Standortfilter zeigt nur Monteure des Standorts', () => {
  const m = baueWochenmatrix({ von: '2026-12-02', monteure, baustellen, standort: 'Nord' });
  assert.deepEqual(m.zeilen.map(z => z.monteur.name), ['Carl']);
});

test('Mehrtägiger Einsatz wird als Segmente start/mitte/ende markiert', () => {
  const eintraege = [0, 1, 2].map(i => ({ datum: ['2026-12-02', '2026-12-03', '2026-12-04'][i], maId: 'm1', bsId: 'b1' }));
  const m = baueWochenmatrix({ von: '2026-12-02', monteure, baustellen, eintraege });
  const z = m.zeilen.find(x => x.monteur.id === 'm1').zellen;
  assert.deepEqual(['2026-12-01','2026-12-02','2026-12-03','2026-12-04'].map(d => zelle(z, d).segment), [null, 'start', 'mitte', 'ende']);
  assert.equal(zelle(z, '2026-12-02').status, 'belegt');
  assert.equal(zelle(z, '2026-12-01').segment, null);
});

test('Doppelbelegung am selben Tag ist ein sichtbarer Konflikt, nichts wird entfernt', () => {
  const eintraege = [{ datum: '2026-12-02', maId: 'm1', bsId: 'b1' }, { datum: '2026-12-02', maId: 'm1', bsId: 'b2' }];
  const m = baueWochenmatrix({ von: '2026-12-02', monteure, baustellen, eintraege });
  const c = zelle(m.zeilen[0].zellen, '2026-12-02');
  assert.equal(c.status, 'konflikt');
  assert.equal(c.eintraege.length, 2);
  assert.equal(m.konflikte, 1);
});

test('Ferien markieren den Tag, ohne einen Einsatz zu verdecken', () => {
  const m = baueWochenmatrix({ von: '2026-12-02', monteure, baustellen,
    eintraege: [{ datum: '2026-12-03', maId: 'm2', bsId: 'b2' }],
    abwesenheiten: [{ maId: 'm2', von: '2026-12-02', bis: '2026-12-03', typ: 'Ferien' }] });
  const z = m.zeilen.find(x => x.monteur.id === 'm2').zellen;
  assert.equal(zelle(z, '2026-12-02').status, 'abwesend');
  assert.equal(zelle(z, '2026-12-03').status, 'abwesend');
  assert.equal(zelle(z, '2026-12-03').eintraege.length, 1, 'Einsatz bleibt sichtbar');
});

test('Farbe je Baustelle ist stabil', () => {
  assert.equal(farbeFuer('b1'), farbeFuer('b1'));
});

test('Große Planung: 40 Monteure, 200 Einsätze in einer Woche', () => {
  const grosse = Array.from({ length: 40 }, (_, i) => ({ id: 'x' + i, name: 'M' + String(i).padStart(2, '0') }));
  const ein = [];
  for (let i = 0; i < 200; i++) ein.push({ datum: ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08'][i % 5], maId: 'x' + (i % 40), bsId: 'b' + (i % 7) });
  const t0 = Date.now();
  const m = baueWochenmatrix({ von: '2026-12-02', monteure: grosse, baustellen: [], eintraege: ein });
  assert.equal(m.zeilen.length, 40);
  assert.ok(Date.now() - t0 < 200, 'Raster in unter 200 ms');
});
