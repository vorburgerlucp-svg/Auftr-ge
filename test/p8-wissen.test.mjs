// P8 Betriebswissen: Oberflächenlogik (ohne Browser). Das Modul wird in einem simulierten Fensterkontext geladen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HIER = dirname(fileURLToPath(import.meta.url));
const quelle = readFileSync(join(HIER, '..', 'office-wissen.js'), 'utf8');
const fenster = {};
vm.runInNewContext(quelle, { window: fenster, document: { readyState: 'complete', getElementById: () => null, addEventListener() {} } });
const T = fenster.OfficeWissen._test;

test('Status-Text: Entwurf, veröffentlicht mit Live-Version, archiviert', () => {
  assert.equal(T.statusText({ status: 'entwurf', version: 2 }), 'Entwurf (Version 2)');
  assert.equal(T.statusText({ status: 'veroeffentlicht', version: 3, live: { version: 2 } }), 'Veröffentlicht (Version 2)');
  assert.equal(T.statusText({ status: 'archiviert', version: 4 }), 'Archiviert');
});

test('Gruppierung nach Kategorie mit Titel-Sortierung, leere Kategorien entfallen', () => {
  const kat = { betriebsregel: 'Betriebsregel', meldeweg: 'Meldeweg', eskalationsregel: 'Eskalationsregel' };
  const g = JSON.parse(JSON.stringify(T.gruppieren([
    { kategorie: 'meldeweg', titel: 'Zweiter' }, { kategorie: 'betriebsregel', titel: 'Bregel' }, { kategorie: 'meldeweg', titel: 'Erster' },
  ], kat)));
  assert.deepEqual(g.map(x => x.kategorie), ['betriebsregel', 'meldeweg']);
  assert.deepEqual(g[1].eintraege.map(e => e.titel), ['Erster', 'Zweiter']);
});

test('Fehlertexte: Versionskonflikt verweist auf Neuladen und sagt, dass nichts gespeichert wurde', () => {
  assert.match(T.fehlerText({ code: 'version_conflict' }), /Nichts wurde gespeichert/);
  assert.match(T.fehlerText({ code: 'invalid_titel' }), /3 Zeichen/);
  assert.match(T.fehlerText({ code: 'unbekannt_x' }), /unbekannt_x/);
});
