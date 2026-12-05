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

// P3 Teil 1: mehrwöchige Baustellen über Kalenderwochengrenzen (Kontext aus Nachbartagen).
test('Jahreswechsel: 28.12.2026 ist KW 53, 04.01.2027 ist KW 1 des Jahres 2027', () => {
  assert.deepEqual(kalenderwoche('2026-12-28'), { jahr: 2026, kw: 53 });
  assert.deepEqual(kalenderwoche('2027-01-04'), { jahr: 2027, kw: 1 });
  const m = baueWochenmatrix({ von: '2026-12-30', monteure, baustellen, eintraege: [] });
  assert.equal(m.kw.kw, 53);
  assert.equal(m.tage[0].datum, '2026-12-28');
});

test('Einsatz über die KW-Grenze: Montag der Folgewoche ist Fortsetzung, kein Neustart', () => {
  // Baustelle b1 läuft Do 24.12. bis Mi 30.12. durch; Woche KW 53 zeigt Mo 28.12. bis Fr 01.01.
  const kontext = [{ datum: '2026-12-23', maId: 'm1', bsId: 'b1' }, { datum: '2026-12-24', maId: 'm1', bsId: 'b1' }, { datum: '2026-12-25', maId: 'm1', bsId: 'b1' }];
  const eintraege = [{ datum: '2026-12-28', maId: 'm1', bsId: 'b1' }, { datum: '2026-12-29', maId: 'm1', bsId: 'b1' }, { datum: '2026-12-30', maId: 'm1', bsId: 'b1' }];
  const m = baueWochenmatrix({ von: '2026-12-28', monteure, baustellen, eintraege, kontext });
  const z = m.zeilen.find(x => x.monteur.id === 'm1').zellen;
  assert.deepEqual(z.map(c => c.segment), ['mitte', 'mitte', 'ende', null, null]);
});

test('Ohne Kontext beginnt die Folgewoche korrekt als Start', () => {
  const eintraege = [{ datum: '2026-12-28', maId: 'm1', bsId: 'b1' }];
  const m = baueWochenmatrix({ von: '2026-12-28', monteure, baustellen, eintraege });
  assert.equal(m.zeilen.find(x => x.monteur.id === 'm1').zellen[0].segment, 'einzel');
});

test('Freitag → Montag der Folgewoche (Wochenende frei) bleibt als Fortsetzung verbunden', () => {
  // Woche KW 52 (21.–27.12.): Einsatz Mi 23.12. bis Fr 25.12.; Montag 28.12. derselben Baustelle liegt im Kontext.
  const kontext = [{ datum: '2026-12-28', maId: 'm1', bsId: 'b1' }];
  const eintraege = [{ datum: '2026-12-23', maId: 'm1', bsId: 'b1' }, { datum: '2026-12-24', maId: 'm1', bsId: 'b1' }, { datum: '2026-12-25', maId: 'm1', bsId: 'b1' }];
  const m = baueWochenmatrix({ von: '2026-12-21', monteure, baustellen, eintraege, kontext });
  const z = m.zeilen.find(x => x.monteur.id === 'm1').zellen;
  assert.deepEqual([z[2].segment, z[3].segment, z[4].segment], ['start', 'mitte', 'mitte']);
});

test('Lücke an einem Werktag unterbricht die Segmentierung über die KW-Grenze', () => {
  // Montag 28.12. hat Einsatz; Freitag 25.12. nicht → Start, nicht Fortsetzung.
  const eintraege = [{ datum: '2026-12-28', maId: 'm1', bsId: 'b1' }, { datum: '2026-12-29', maId: 'm1', bsId: 'b1' }];
  const m = baueWochenmatrix({ von: '2026-12-28', monteure, baustellen, eintraege, kontext: [{ datum: '2026-12-22', maId: 'm1', bsId: 'b1' }] });
  assert.equal(m.zeilen.find(x => x.monteur.id === 'm1').zellen[0].segment, 'start');
});

test('Einsätze außerhalb der Woche erscheinen nicht als Zellen', () => {
  const kontext = [{ datum: '2026-12-25', maId: 'm1', bsId: 'b1' }];
  const m = baueWochenmatrix({ von: '2026-12-28', monteure, baustellen, eintraege: [], kontext });
  assert.ok(m.zeilen.every(x => x.zellen.every(c => c.eintraege.length === 0)));
});
