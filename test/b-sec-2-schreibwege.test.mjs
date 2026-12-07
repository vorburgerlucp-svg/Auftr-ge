// B-SEC-2: Die Büro-Oberfläche (index.html) schreibt nicht mehr direkt nach Firebase.
// Alle Bestandsschreibvorgänge laufen über save() → syncMergeSpeichern → officeBestandTransaktion → /app/office/bestand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('B-SEC-2: keine Firebase-Schreibaufrufe mehr in der Oberfläche', () => {
  const treffer = html.match(/dbRef\s*\.\s*(transaction|set|update|push|remove|setWithPriority)\s*\(/g) || [];
  assert.deepEqual(treffer, []);
});

test('B-SEC-2: Bestandsspeicherung läuft ausschließlich über den Worker', () => {
  const start = html.indexOf('async function syncMergeSpeichern(doVerify) {');
  assert.ok(start >= 0, 'syncMergeSpeichern fehlt');
  const rumpf = html.slice(start, html.indexOf('\nfunction save(opts)', start));
  assert.match(rumpf, /officeBestandTransaktion\(doVerify\)/);
  assert.doesNotMatch(rumpf, /dbRef/);
});

test('B-SEC-2: forceSave überschreibt nicht mehr paralleler Änderungen', () => {
  const start = html.indexOf('function forceSave() {');
  const rumpf = html.slice(start, html.indexOf('\n</script>', start));
  assert.doesNotMatch(rumpf, /dbRef|set\(|UNBEDINGT/);
  assert.match(rumpf, /save\(\{ verify: true \}\)/);
});

test('B-SEC-2: Excel-Gateway weist Planänderungen über den Legacy-Weg ab', () => {
  const start = html.indexOf('async function excelAtomarAendern(');
  const rumpf = html.slice(start, html.indexOf('\nfunction ', start + 10));
  assert.match(rumpf, /Planänderungen sind über diesen Weg nicht möglich/);
  assert.doesNotMatch(rumpf, /dbRef/);
});
