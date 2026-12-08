// Bestellmail Nr. 58, Variante A – Büro-Oberfläche für unklaren Versand.
// Prüft die Klärungskarte mit einer minimalen DOM-Attrappe (kein Browser, kein Netzwerk).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const start = html.indexOf('const bestellAktionLaeuft = new Set();');
const end = html.indexOf('async function bestellungBuero(id, aktion, grund) {');

class El {
  constructor(tag) { this.tagName = tag; this.children = []; this.style = {}; this.className = ''; this.textContent = ''; this.onclick = null; this.type = ''; }
  append(...xs) { for (const x of xs) if (x) this.children.push(x); }
  replaceChildren(...xs) { this.children = []; this.append(...xs); }
  get classNameValue() { return this.className; }
}
const documentStub = { createElement: t => new El(t), getElementById: () => null };

function laden(extra = {}) {
  const sandbox = {
    document: documentStub, toast() {}, confirm: () => true, prompt: () => '',
    bzSession: { id: 'x' }, bzCall: async () => ({}),
    console
  };
  vm.createContext(sandbox);
  vm.runInContext(html.slice(start, end), sandbox);
  return sandbox;
}

function buttons(karte) {
  const out = [];
  const walk = n => { if (n.tagName === 'button') out.push(n.textContent); (n.children || []).forEach(walk); };
  walk(karte);
  return out;
}

const unklar = {
  id: 'bst_1', monteurName: 'Testmonteur', siteName: 'Testbaustelle', status: 'freigegeben',
  mail: { status: 'unklar', attempts: 1, unklarSeit: '2026-12-08T10:00:00.000Z', lastError: 'mail_unklar' },
  verlauf: [{ at: '2026-12-08T09:59:00.000Z', action: 'versand_beansprucht', nach: 'freigegeben' }]
};
const fehlgeschlagen = { ...unklar, status: 'versand_fehlgeschlagen', mail: { status: 'failed', attempts: 1, lastError: 'mail_http_403' } };

test('Quelltext: Klärungsaufruf und Klärungsliste sind angeschlossen', () => {
  assert.match(html, /\/app\/office\/bestellung\/' \+ encodeURIComponent\(id\) \+ '\/versand-klaeren'/);
  assert.match(html, /const r = await bzCall\('GET', '\/app\/office\/bestellanfragen'\);/);
  assert.match(html, /anfragen = r\.anfragen \|\| \[\]; klaerung = r\.klaerung \|\| \[\];/);
});

test('unklarer Versand: keine Wiederholungsschaltfläche, nur Klärung mit Bestätigung', () => {
  const s = laden();
  const karte = s.klaerungKarte(unklar);
  const b = buttons(karte);
  assert.deepEqual(b, ['Versand bestätigt', 'Nicht versendet']);
  const text = JSON.stringify(karte, (k, v) => (k === 'onclick' ? undefined : v));
  assert.match(text, /möglicherweise bereits versendet/);
  assert.doesNotMatch(text, /Erneut versenden/);
});

test('eindeutig nicht versendet: erneuter Versand ist als bewusste Aktion verfügbar', () => {
  const s = laden();
  const b = buttons(s.klaerungKarte(fehlgeschlagen));
  assert.deepEqual(b, ['Erneut versenden']);
});

test('Verlauf und Versuchsanzahl werden sichtbar angezeigt', () => {
  const s = laden();
  const text = JSON.stringify(s.klaerungKarte(unklar), (k, v) => (k === 'onclick' ? undefined : v));
  assert.match(text, /Versandversuche: 1/);
  assert.match(text, /versand_beansprucht/);
});
