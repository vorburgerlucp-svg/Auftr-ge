// Nachweis, dass die historischen Frontend-Korrekturen 55e0853, 61ee3cc, bbb401a im aktuellen Release-Kandidaten
// enthalten sind (Quelltext-Pruefung, kein Browser). Die serverseitige Durchsetzung steht in den Backend-Tests
// (bestand-schutz, lager-buchung, lager-buchung-route).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const monteur = readFileSync(new URL('../monteur.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// 55e0853 – verständliche Fehlermeldungen für abgelehnte Bestandsspeicherung
test('55e0853: abgelehnte Bestandsspeicherung zeigt verständlichen Text statt nur Fehlercode', () => {
  for (const code of ['monteur_mehrfach_belegt', 'bestand_nur_ueber_buchung', 'mitarbeiter_loeschen_nicht_erlaubt']) {
    assert.match(index, new RegExp(code), 'Fehlercode ' + code);
  }
  assert.match(index, /BEST_FEHLER_TEXT\[e && e\.code\] \|\|/);
});

// 61ee3cc – Bestand nur über serverseitige Buchung; Serverablehnung sichtbar; Monteur-Sprache ohne Browser-Speicher
test('61ee3cc: Bestandsänderung in der Büro-Oberfläche läuft über die Buchung, nicht über lokales Verwerfen', () => {
  assert.doesNotMatch(index, /a\.bestand = Math\.max\(0, a\.bestand \+ delta\)/);
  assert.match(index, /async function updateBestand\(id, delta\)/);
});

test('61ee3cc: Serverablehnung beim Speichern wird dem Büro angezeigt', () => {
  assert.match(index, /Der Server hat die Änderung abgelehnt/);
});

test('61ee3cc: Monteur-Sprachwahl wird nicht im Browser-Speicher abgelegt', () => {
  assert.doesNotMatch(monteur, /localStorage\.(setItem|getItem)\([^)]*(sprache|Sprach|WISSEN_SPRACH)/);
  assert.match(monteur, /let wissenSpracheWahl = 'de';/);
});

// bbb401a – zentrale Buchungsfunktion mit requestId; Konflikt als Ergebnis
test('bbb401a: zentrale Funktion bestandBuchenAtomar mit requestId existiert und wird genutzt', () => {
  assert.match(index, /async function bestandBuchenAtomar\(artikelId, delta, requestId\)/);
  assert.match(index, /bzCall\('POST', '\/app\/office\/lager\/buchung', \{ requestId: rid, artikelId, delta \}\)/);
  assert.match(index, /const res = await bestandBuchenAtomar\(id, delta\);/);
});

test('bbb401a: requestId-Konflikt wird als Ergebnis gemeldet, nicht als Ausnahme', () => {
  assert.match(index, /if \(e && e\.code === 'requestId_konflikt'\) return \{ ok: false, konflikt: true, code: e\.code \};/);
});
