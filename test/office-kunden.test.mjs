// P4 Büro-Ansicht „Kunden und Aufträge“: Zeilenmodell für die Hierarchie (auf- und zuklappbar), Zeitraumtext,
// Dublettenanzeige nur als Vorschlag. Rein lokal, synthetische Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { ansichtZeilen, zeitraumText, dublettenAnzeige } = require('../office-kunden.js');

const daten = {
  kunden: [{
    schluessel: 'name:beta',
    kunde: 'Beta AG',
    anzahlBaustellen: 1,
    jahre: [{
      jahr: 2026,
      kws: [
        { kw: 52, montag: '2026-12-21', baustellen: [{ id: '10', name: 'Synthetik 10', von: '2026-12-21', bis: '2027-01-08', fortsetzung: false, auftragsnummer: null }] },
        { kw: 53, montag: '2026-12-28', baustellen: [{ id: '10', name: 'Synthetik 10', von: '2026-12-21', bis: '2027-01-08', fortsetzung: true, auftragsnummer: null }] },
      ],
    }],
    ohneZeitraum: [],
  }],
  dubletten: [
    { kunden: ['name:a', 'name:b'], namen: ['Muster AG', 'Musterr'], grund: 'ein Name enthält den anderen', aktion: 'pruefen', hinweis: 'Nur Vorschlag' },
  ],
};

test('Standard: Firma, Jahr, KW und Baustellen sind offen', () => {
  const z = ansichtZeilen(daten, new Set());
  assert.deepEqual(z.map(x => x.typ), ['firma', 'jahr', 'kw', 'baustelle', 'kw', 'baustelle']);
  assert.equal(z[0].offen, true);
});

test('Mehrwöchige Baustelle erscheint in jeder KW, Fortsetzung markiert', () => {
  const z = ansichtZeilen(daten, new Set());
  const bs = z.filter(x => x.typ === 'baustelle');
  assert.equal(bs.length, 2);
  assert.equal(bs[0].baustelle.fortsetzung, false);
  assert.equal(bs[1].baustelle.fortsetzung, true);
});

test('Zuklappen einer KW blendet nur deren Baustellen aus', () => {
  const z = ansichtZeilen(daten, new Set(['w:name:beta:2026:52']));
  assert.equal(z.filter(x => x.typ === 'baustelle').length, 1);
  assert.equal(z.find(x => x.key === 'w:name:beta:2026:52').offen, false);
});

test('Zuklappen des Jahres blendet alle KW aus, Firma bleibt', () => {
  const z = ansichtZeilen(daten, new Set(['j:name:beta:2026']));
  assert.deepEqual(z.map(x => x.typ), ['firma', 'jahr']);
});

test('Zuklappen der Firma blendet alles darunter aus', () => {
  const z = ansichtZeilen(daten, new Set(['f:name:beta']));
  assert.deepEqual(z.map(x => x.typ), ['firma']);
  assert.equal(z[0].offen, false);
});

test('Zeitraumtext im Schweizer Format, ohne Zeitraum klar benannt', () => {
  assert.equal(zeitraumText({ von: '2026-12-07', bis: '2026-12-25' }), '07.12.2026 – 25.12.2026');
  assert.equal(zeitraumText({ von: null, bis: null }), 'ohne Zeitraum');
});

test('Dublettenanzeige zeigt nur Vorschläge mit Aktion „pruefen“', () => {
  assert.equal(dublettenAnzeige(daten).length, 1);
  assert.equal(dublettenAnzeige({ dubletten: [{ aktion: 'zusammenfuehren' }] }).length, 0);
  assert.equal(dublettenAnzeige({}).length, 0);
});

test('Ohne Daten keine Zeilen', () => {
  assert.deepEqual(ansichtZeilen(null, []), []);
});

const { kundenAenderung, kundenPflichtFehlt, kundenFehlerText } = require('../office-kunden.js');

test('Neuanlage sendet nur ausgefüllte Felder', () => {
  const body = kundenAenderung({ kunde: 'Synthetik AG', name: 'Test-Baustelle', von: '2026-12-07', bis: '2026-12-08', adresse: '', notiz: '   ' }, {}, true);
  assert.deepEqual(body, { kunde: 'Synthetik AG', name: 'Test-Baustelle', von: '2026-12-07', bis: '2026-12-08' });
});

test('Änderung sendet nur geänderte Felder, leer löscht bewusst', () => {
  const original = { kunde: 'Synthetik AG', name: 'Alt', adresse: 'Weg 1', notiz: 'x' };
  const body = kundenAenderung({ kunde: 'Synthetik AG', name: 'Neu', adresse: '', notiz: 'x' }, original, false);
  assert.deepEqual(body, { name: 'Neu', adresse: '' });
});

test('Unveränderte Änderung ergibt leeren Body', () => {
  assert.deepEqual(kundenAenderung({ name: 'A' }, { name: 'A' }, false), {});
});

test('Pflichtfelder bei Neuanlage werden erkannt', () => {
  assert.deepEqual(kundenPflichtFehlt({ kunde: 'X', name: '', von: '2026-01-01', bis: '' }, true), ['name', 'bis']);
  assert.deepEqual(kundenPflichtFehlt({}, false), []);
});

test('Backend-Fehlercodes werden deutsch und verständlich übersetzt', () => {
  assert.match(kundenFehlerText('baustelle_doppelt'), /existiert bereits/);
  assert.match(kundenFehlerText('zeitraum_ungueltig'), /Bis-Datum/);
  assert.equal(kundenFehlerText('unbekannt_xyz'), 'Speichern fehlgeschlagen. Bitte erneut versuchen.');
});

test('Versionskonflikt erhält eine verständliche Meldung mit Handlungsanweisung', () => {
  const m = kundenFehlerText('version_konflikt');
  assert.match(m, /inzwischen von einer anderen Person geändert/);
  assert.match(m, /erneut öffnen/);
});

const { konfliktZusammenfuehren } = require('../office-kunden.js');

test('Konflikt: eigene Änderung bleibt, unveränderte Felder übernehmen den aktuellen Stand', () => {
  const alt = { kundeTelefon: '079 000', name: 'Alt', notiz: 'x' };
  const aktuell = { kundeTelefon: '079 111 22 33', name: 'Alt', notiz: 'neu von A' };
  const eigene = { kundeTelefon: '0170 999', name: 'Alt', notiz: 'x' };
  const { werte, hinweise } = konfliktZusammenfuehren(alt, aktuell, eigene, ['kundeTelefon', 'name', 'notiz']);
  assert.equal(werte.kundeTelefon, '0170 999');
  assert.equal(werte.notiz, 'neu von A');
  assert.equal(werte.name, 'Alt');
  assert.deepEqual(hinweise.map(h => h.feld), ['kundeTelefon', 'notiz']);
  assert.equal(hinweise[0].aktuell, '079 111 22 33');
  assert.equal(hinweise[0].eigene, '0170 999');
  assert.equal(hinweise[0].eigeneAenderung, true);
  assert.equal(hinweise[1].eigeneAenderung, false);
});

test('Konflikt ohne Abweichungen: keine Hinweise', () => {
  const { hinweise } = konfliktZusammenfuehren({ a: '1' }, { a: '1' }, { a: '1' }, ['a']);
  assert.deepEqual(hinweise, []);
});

const { dokumentKategorieText } = require('../office-kunden.js');

test('Dokumentkategorien werden verständlich angezeigt, unbekannte gelten als „Nur Büro“', () => {
  assert.equal(dokumentKategorieText('intern'), 'Nur Büro');
  assert.equal(dokumentKategorieText('baustelle'), 'Baustelle');
  assert.equal(dokumentKategorieText('persoenlich'), 'Persönlich');
  assert.equal(dokumentKategorieText('unbekannt'), 'Nur Büro');
});
