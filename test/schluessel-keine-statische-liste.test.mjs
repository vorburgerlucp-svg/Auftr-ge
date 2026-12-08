// Schutz: Die Ausgangs-Schluesselliste (Mitarbeiternamen mit Schluesselnummern) darf nicht mehr statisch
// in der ausgelieferten index.html stehen. Die Pruefung gilt unabhaengig von Anmeldung und Rolle, weil eine
// statische Datei vor jeder Anmeldung abrufbar ist. Berechtigte Zugriffe laufen ueber den Server, nicht ueber HTML.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('nicht angemeldet: index.html enthaelt keine Ausgangs-Schluesselliste', () => {
  assert.doesNotMatch(html, /SCHLUESSEL_AUSGANGSLISTE/);
  assert.doesNotMatch(html, /Ausgangs-Schl[üu]sselliste/);
});

test('nicht angemeldet: keine Import-Oberflaeche und keine Import-Funktionen mehr im Quelltext', () => {
  assert.doesNotMatch(html, /schl-import/);
  assert.doesNotMatch(html, /schluesselImport(Vorschau|Ausfuehren)/);
  assert.doesNotMatch(html, /schluesselPersonFinden/);
});

test('nicht angemeldet: keine Zahlen-Namens-Tabelle im Quelltext (Schluesselnummern mit Personen)', () => {
  // Eine Tabelle aus vielen Eintraegen ['<4-stellige Nummer>', ...] ist das Muster der frueheren Liste.
  const treffer = html.match(/\[\s*'\d{4}'\s*,\s*[BE]\s*,/g) || [];
  assert.equal(treffer.length, 0, 'eingebettete Schluesseltabelle gefunden');
});
