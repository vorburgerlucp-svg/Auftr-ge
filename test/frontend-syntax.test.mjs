// Prueft, dass jedes Inline-Skript der HTML-Seiten und jede JS-Datei im Frontend-Wurzelordner
// syntaktisch gueltig ist. vm.Script kompiliert nur, fuehrt den Code aber nicht aus.
// Hintergrund: Eine fehlerhafte Textersetzung in index.html (48b35b0) hat ein Inline-Skript
// unparsbar gemacht; Login und alle Funktionen dieser Seite fielen aus, ohne dass ein Test lief.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const htmlDateien = readdirSync(ROOT).filter(f => f.endsWith('.html'));
const jsDateien = readdirSync(ROOT).filter(f => f.endsWith('.js'));

function inlineSkripte(html) {
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
  const ergebnis = [];
  let m;
  while ((m = re.exec(html))) {
    if (m[1].trim()) ergebnis.push({ code: m[1], zeile: html.slice(0, m.index).split('\n').length });
  }
  return ergebnis;
}

function pruefeSyntax(code, name) {
  new vm.Script(code, { filename: name });
}

test('alle Inline-Skripte der HTML-Seiten sind syntaktisch gueltig', () => {
  assert.ok(htmlDateien.length > 0, 'keine HTML-Dateien gefunden');
  for (const datei of htmlDateien) {
    const html = readFileSync(new URL(datei, ROOT), 'utf8');
    for (const { code, zeile } of inlineSkripte(html)) {
      assert.doesNotThrow(() => pruefeSyntax(code, `${datei}:${zeile}`), `Syntaxfehler in ${datei} (Skript ab Zeile ${zeile})`);
    }
  }
});

test('alle JS-Dateien im Frontend-Wurzelordner sind syntaktisch gueltig', () => {
  assert.ok(jsDateien.length > 0, 'keine JS-Dateien gefunden');
  for (const datei of jsDateien) {
    const code = readFileSync(new URL(datei, ROOT), 'utf8');
    assert.doesNotThrow(() => pruefeSyntax(code, datei), `Syntaxfehler in ${datei}`);
  }
});

test('index.html: loadDefaultArtikel ist als Funktionsdeklaration vorhanden (Regression 48b35b0)', () => {
  const html = readFileSync(new URL('index.html', ROOT), 'utf8');
  assert.match(html, /\nfunction loadDefaultArtikel\(\) \{/);
  assert.doesNotMatch(html, /standard-arrays/);
});
