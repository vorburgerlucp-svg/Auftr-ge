// Datenschutz-Korrektur Release-Kandidat: keine realen Mitarbeiter-, Arbeitszeit- oder Fahrzeugdaten
// in den ausgelieferten Dateien. Reine Quelltext-Pruefung, kein Browser, kein Netz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lese = (datei) => readFileSync(new URL('../' + datei, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const index = lese('index.html');
const monteur = lese('monteur.html');

// Namen aus den entfernten Listen (Fahrzeug-Monteure, Mitarbeiter, Fehlende-Monteure-Liste).
const REALE_NAMEN = ['Krakau', 'Ibrahimaj', 'Bekim', 'Weingand', 'Bodein', 'Caniard', 'Flieller', 'Stefanovic',
  'Umbrecht', 'Kubach', 'Golec', 'Gompotk', 'Voltz', 'Mateus', 'Bohler', 'Mitteregger', 'Dauti', 'Schwalk',
  'Höfs', 'Marbois', 'Feigel', 'Ribstein', 'Dubs', 'Thibeault', 'Bouhadjar', 'Fournier', 'Falasea',
  'Sester', 'Clement', 'Ducki', 'Vorburger', 'Härter', 'Franck Sebastian', 'Urs Graf'];

function funktionsRumpf(quelle, name) {
  const a = quelle.indexOf(`function ${name}(`);
  assert.ok(a >= 0, `Funktion ${name} vorhanden`);
  const b = quelle.indexOf('\n}\n', a);
  return quelle.slice(a, b);
}

test('Keine statischen Mitarbeiter- oder Fahrzeuglisten mehr', () => {
  assert.doesNotMatch(index, /STANDARD_MITARBEITER/);
  assert.doesNotMatch(index, /STANDARD_FAHRZEUGE/);
  assert.doesNotMatch(index, /fehlendeListe/);
});

test('Keine realen Personennamen in index.html und monteur.html', () => {
  for (const name of REALE_NAMEN) {
    assert.equal(index.includes(name), false, `Name in index.html: ${name}`);
    assert.equal(monteur.includes(name), false, `Name in monteur.html: ${name}`);
  }
});

test('Keine Kontrollschild-Nummern im Quelltext', () => {
  assert.doesNotMatch(index, /\b(LU|AG)\s?\d{6}\b/);
  assert.doesNotMatch(index, /migrationKontrollschilderRestore/);
});

test('Auto-Import lädt keine Fahrzeuge oder Mitarbeiter mehr', () => {
  const rumpf = funktionsRumpf(index, 'loadDefaultArtikel').replace(/if \(!state\.(mitarbeiter|fahrzeuge)\) state\.\1 = \[\];/g, '');
  assert.doesNotMatch(rumpf, /state\.fahrzeuge\s*=\s*/);
  assert.doesNotMatch(rumpf, /state\.mitarbeiter\s*=\s*/);
  assert.match(rumpf, /PETERHANS_ARTIKEL/, 'Artikel-Import bleibt erhalten');
});

test('Bestehende Mitarbeiter und Zuordnungen werden nicht gelöscht oder überschrieben', () => {
  for (const fn of ['migrationMitarbeiterPins', 'loadDefaultArtikel']) {
    // Initialisierung (leeres Array nur falls undefiniert) ist nicht destruktiv.
    const rumpf = funktionsRumpf(index, fn).replace(/if \(!state\.(mitarbeiter|fahrzeuge)\) state\.\1 = \[\];/g, '');
    assert.doesNotMatch(rumpf, /state\.mitarbeiter\s*=\s*\[/, `${fn} ersetzt die Mitarbeiterliste nicht`);
    assert.doesNotMatch(rumpf, /state\.fahrzeuge\s*=\s*\[/, `${fn} ersetzt die Fahrzeugliste nicht`);
    assert.doesNotMatch(rumpf, /\.splice\(/, `${fn} löscht keine Einträge`);
  }
});

test('Tobias-Admin-Regel und Testbaustellen-Migration bleiben funktionsfähig', () => {
  assert.match(index, /tobiasAdmins\.forEach\(tobias => \{ if \(!tobias\.admin\) tobias\.admin = true; \}\);/);
  assert.match(monteur, /find\(m => m\.admin === true\)/);
});
