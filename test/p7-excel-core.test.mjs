// P7 Excel-Abgleich, reiner Teil: Einlesen der synthetischen XLSX-Dateien mit der lokal eingebundenen SheetJS-Version
// (vendor/xlsx, 0.20.3), Raster-Erkennung, Zeilenprüfung, Zeitraum und Ablehnung unbrauchbarer Dateien.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const core = require('../office-excel-core.js');
const XLSX = require('../vendor/xlsx/xlsx-0.20.3.full.min.js');

const datei = name => readFileSync(new URL('./fixtures/p7/' + name, import.meta.url));
const bytesVon = name => { const b = datei(name); return new Uint8Array(b).buffer; };

test('SheetJS 0.20.3 ist lokal eingebunden und liest Zeilen (keine externe Quelle)', () => {
  assert.equal(typeof XLSX.read, 'function');
  assert.equal(XLSX.version, '0.20.3');
});

test('Neue Einsätze: Raster wird erkannt, Statuszeile und unbekannte Auftragsnummer bleiben als Text erhalten', () => {
  const r = core.xlsxZeilenLesen(bytesVon('p7-wochenplan-neu.xlsx'), XLSX);
  assert.equal(r.ok, true, JSON.stringify(r));
  const w = core.wochenplanAusTabelle(r.rows);
  assert.equal(w.ok, true);
  assert.deepEqual(w.tage, ['2026-11-02', '2026-11-03', '2026-11-04']);
  assert.equal(w.zeilen.length, 5);
  assert.deepEqual(w.zeilen[0], { datum: '2026-11-02', monteurName: 'Test Eins', text: 'Auftrag 4711 07:00-12:00' });
  assert.ok(w.zeilen.some(z => z.text === 'Urlaub' && z.monteurName === 'Test Zwei'));
  assert.ok(w.zeilen.some(z => z.text.includes('9999')));
});

test('Datei ohne Wochenplan-Kopf: klare Ablehnung, kein Teilimport', () => {
  const r = core.xlsxZeilenLesen(bytesVon('p7-keine-wochenplan.xlsx'), XLSX);
  assert.equal(r.ok, true);
  const w = core.wochenplanAusTabelle(r.rows);
  assert.equal(w.ok, false);
  assert.equal(w.fehler, 'kein_wochenplan');
});

test('Konflikt- und Doppelt-Dateien werden gelesen; Doppelt-Zelle bleibt als ein Text', () => {
  const k = core.wochenplanAusTabelle(core.xlsxZeilenLesen(bytesVon('p7-wochenplan-konflikt.xlsx'), XLSX).rows);
  assert.equal(k.zeilen.length, 1);
  assert.equal(k.zeilen[0].monteurName, 'Test Zwei');
  const d = core.wochenplanAusTabelle(core.xlsxZeilenLesen(bytesVon('p7-wochenplan-doppelt.xlsx'), XLSX).rows);
  assert.equal(d.zeilen.length, 1);
  assert.match(d.zeilen[0].text, /4711.*4712/);
});

test('Zeilenprüfung: ungültiges Datum, fehlender Name und doppelte Zeile werden gemeldet', () => {
  const v = core.validiereZeilen([
    { datum: '2026-11-03', monteurName: 'Test Eins', text: 'Auftrag 4711' },
    { datum: '2026-11-03', monteurName: 'Test Eins', text: 'Auftrag 4711' },
    { datum: '31.02.2026', monteurName: 'Test Eins', text: 'Auftrag 4712' },
    { datum: '2026-11-04', monteurName: '', text: 'Auftrag 4712' },
    { datum: '2026-11-05', monteurName: 'Test Zwei', text: '' },
  ]);
  assert.equal(v.zeilen.length, 1);
  assert.deepEqual(v.fehler.map(f => f.grund), ['doppelt_in_datei', 'datum_ungueltig', 'monteur_fehlt', 'text_fehlt']);
  assert.equal(v.von, '2026-11-03');
  assert.equal(v.bis, '2026-11-03');
});

test('Zeitraum: höchstens 62 Tage, sonst Fehler', () => {
  assert.equal(core.zeitraumFuer('2026-11-02', '2026-11-04').ok, true);
  assert.equal(core.zeitraumFuer('2026-11-02', '2027-02-01').fehler, 'zeitraum_ungueltig');
  assert.equal(core.zeitraumFuer(null, '2026-11-04').fehler, 'kein_zeitraum');
});

test('Ablehnung: keine XLSX-Signatur, zu große Datei, fehlende Bibliothek, leere Datei', () => {
  assert.equal(core.xlsxZeilenLesen(new TextEncoder().encode('Datum;Name').buffer, XLSX).fehler, 'kein_xlsx');
  assert.equal(core.xlsxZeilenLesen(new Uint8Array(core.MAX_BYTES + 1).buffer, XLSX).fehler, 'datei_zu_gross');
  assert.equal(core.xlsxZeilenLesen(bytesVon('p7-wochenplan-neu.xlsx'), undefined).fehler, 'bibliothek_fehlt');
  assert.equal(core.xlsxZeilenLesen(new ArrayBuffer(0), XLSX).fehler, 'datei_leer');
});

test('Prüfgruppen: neu, geändert, unverändert, nicht zuordenbar, nur im LagerTool; abgelehnte Zeile nie doppelt', () => {
  const g = core.abgleichGruppen({
    zeilen: [
      { datum: '2026-11-03', monteurId: 'm1', bsId: '1001', status: 'nur_in_excel' },
      { datum: '2026-11-04', monteurId: 'm2', bsId: '1002', status: 'nur_in_excel' },
      { datum: '2026-11-02', monteurId: 'm2', bsId: '1001', status: 'anderer_monteur' },
      { datum: '2026-11-02', monteurId: 'm1', bsId: '1002', status: 'uebereinstimmung' },
      { datum: '2026-11-02', monteurId: 'm1', bsId: '1003', status: 'nur_im_lagertool' },
    ],
    nichtUebernommen: [{ datum: '2026-11-04', maId: 'm2', bsId: '1002', grund: 'monteur_unbekannt' }],
    unklar: [{ datum: '2026-11-05', monteurName: 'Test X', text: 'Auftrag 9999', grund: 'Monteur nicht eindeutig zuordenbar' }],
  });
  assert.equal(g.neu.length, 1);
  assert.equal(g.neu[0].bsId, '1001');
  assert.equal(g.geaendert.length, 1);
  assert.equal(g.unveraendert.length, 1);
  assert.equal(g.nurImLagertool.length, 1);
  assert.equal(g.nichtUebernommen.length, 1);
  assert.equal(g.nichtZuordenbar.length, 1);
});

test('Deutsche Datumsform im Kopf wird als ISO-Datum übernommen', () => {
  const w = core.wochenplanAusTabelle([['Monteur', '02.11.2026', '03.11.2026'], ['Test Eins', 'Auftrag 4711', '']]);
  assert.equal(w.ok, true);
  assert.deepEqual(w.tage, ['2026-11-02', '2026-11-03']);
  assert.equal(w.zeilen[0].datum, '2026-11-02');
});
