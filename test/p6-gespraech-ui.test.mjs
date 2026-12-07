// P6 Büro-Gesprächsansicht (Oberfläche): Gruppierung je Monteur, chronologischer Verlauf, Ungelesen-Markierung,
// Aufgabenbezug. Prüft die ausgelieferte Quelle; die Logik läuft im Browser (Playwright-Abnahme).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../office-comms.js', import.meta.url), 'utf8');

test('P6: Anfragen werden je Monteur zu einem Gespräch gruppiert', () => {
  assert.match(src, /function gespraeche\(liste\)/);
  assert.match(src, /for\(const \[gruppe,eintraege\] of gespraeche\(requests\)\)/);
});

test('P6: Verlauf ist chronologisch sortiert', () => {
  assert.match(src, /sort\(\(a,b\)=>String\(a\.createdAt\|\|''\)\.localeCompare\(String\(b\.createdAt\|\|''\)\)\)/);
});

test('P6: Ungelesen-Markierung nutzt das Lesefeld und den Lese-Endpunkt', () => {
  assert.match(src, /officeGelesenAt/);
  assert.match(src, /\/app\/admin\/requests\/'\+encodeURIComponent\(item\.id\)\+'\/gelesen'/);
});

test('P6: Aufgabenbezug wird angezeigt', () => {
  assert.match(src, /item\.aufgabe/);
});

test('P6: Inhalte werden nur als Text eingefügt', () => {
  assert.doesNotMatch(src, /innerHTML/);
});
