// Telefonnummern im Assistenten-Antworttext sind anklickbar (tel:-Link); Datumsangaben bleiben Text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const quelle = readFileSync(new URL('../monteur-assistant.js', import.meta.url), 'utf8');
const start = quelle.indexOf('  function replyNode(text){');
const ende = quelle.indexOf('  function render(data){');
assert.ok(start > 0 && ende > start, 'replyNode im Quelltext gefunden');

function neuerKontext() {
  const document = {
    createDocumentFragment: () => ({ kinder: [], append(...n) { this.kinder.push(...n); } }),
    createTextNode: t => ({ typ: 'text', text: t }),
  };
  const el = (tag, content) => ({ typ: 'el', tag, text: content === undefined ? '' : String(content), href: null });
  const ctx = vm.createContext({ document, el });
  vm.runInContext(quelle.slice(start, ende) + '\nthis.replyNode = replyNode;', ctx);
  return ctx;
}
const teile = frag => frag.kinder.map(k => (k.typ === 'text' ? { text: k.text } : { link: k.text, href: k.href }));

test('Telefonnummer wird zum tel:-Link, Text drumherum bleibt erhalten', () => {
  const ctx = neuerKontext();
  const r = teile(ctx.replyNode('Ansprechperson: Anna Beispiel, +41 61 000 00 00. Bitte anrufen.'));
  assert.deepEqual(r, [
    { text: 'Ansprechperson: Anna Beispiel, ' },
    { link: '+41 61 000 00 00', href: 'tel:+41610000000' },
    { text: '. Bitte anrufen.' },
  ]);
});

test('Nationale Nummer ohne Plus wird verlinkt', () => {
  const ctx = neuerKontext();
  const r = teile(ctx.replyNode('Projektleitung: 061 000 00 00'));
  assert.equal(r[1].href, 'tel:0610000000');
});

test('Datumsangaben und Uhrzeiten sind keine Telefonnummern', () => {
  const ctx = neuerKontext();
  assert.equal(ctx.replyNode('Ferien vom 12.12.2026 bis 01.07.2027, ab 07:30 Uhr'), null);
});

test('Leerer Text und Text ohne Nummer bleiben reiner Text (null)', () => {
  const ctx = neuerKontext();
  assert.equal(ctx.replyNode(undefined), null);
  assert.equal(ctx.replyNode('Bitte Baustelle nennen.'), null);
});
