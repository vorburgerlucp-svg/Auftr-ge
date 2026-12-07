// P8 Büro-Oberfläche: Übersetzungsstatus je Sprache und Anforderung. Geladen wie in p8-wissen.test.mjs (vm, ohne DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const quelle = readFileSync(new URL('../office-wissen.js', import.meta.url), 'utf8');
function laden() {
  const fenster = { };
  const dokument = { readyState: 'complete', getElementById: () => null, addEventListener() {} };
  const ctx = vm.createContext({ window: fenster, document: dokument, console });
  vm.runInContext(quelle, ctx);
  return vm.runInContext('window.OfficeWissen', ctx) || fenster.OfficeWissen;
}

test('Übersetzungszeile: fehlende Sprachen sind sichtbar', () => {
  const W = laden();
  const z = W._test.uebersetzungsZeile({ live: { version: 2, i18n: {} } });
  assert.match(z, /Französisch fehlt/);
  assert.match(z, /Italienisch fehlt/);
});

test('Übersetzungszeile: nur die passende Version zählt', () => {
  const W = laden();
  const z = W._test.uebersetzungsZeile({ live: { version: 3, i18n: { fr: { version: 2, status: 'uebersetzt' }, pl: { version: 3, status: 'uebersetzt' } } } });
  assert.match(z, /Französisch fehlt/, 'alte Version gilt nicht');
  assert.match(z, /Polnisch ✓/);
});

test('Übersetzungszeile: nicht verfügbarer Dienst wird benannt', () => {
  const W = laden();
  const z = W._test.uebersetzungsZeile({ live: { version: 1, i18n: { en: { version: 1, status: 'nicht_verfuegbar' } } } });
  assert.match(z, /Englisch \(kein Übersetzungsdienst\)/);
});

test('Büro-Oberfläche: Übersetzung nur auf Anforderung, Text als reiner Text', () => {
  assert.match(quelle, /\/app\/admin\/wissen\/\$\{encodeURIComponent\(id\)\}\/uebersetzen/);
  assert.doesNotMatch(quelle, /innerHTML/);
});
