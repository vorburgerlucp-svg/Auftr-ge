// Sicherheitsbereinigung Release-Kandidat: historische Zollikon-Migration und feste Kontaktadressen
// sind aus der ausgelieferten index.html entfernt. Reine Quelltext-Pruefung, kein Browser, kein Netz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('Zollikon: keine Migrationsfunktion, kein Aufruf, keine Baustelle im Quelltext', () => {
  assert.doesNotMatch(html, /migrationZollikon/);
  assert.doesNotMatch(html, /_zollikonMigriert/);
  assert.doesNotMatch(html, /R\+S Zollikon/);
});

test('Zollikon-Team: keine namentliche Rollenzuweisung im Quelltext', () => {
  assert.doesNotMatch(html, /Zollikon-Team/);
  assert.doesNotMatch(html, /pinMap/);
  assert.doesNotMatch(html, /Mitteregger Christian': \{ rolle/);
});

test('Kontakt-E-Mails: keine festen Adressen in der ausgelieferten Datei', () => {
  for (const adresse of ['lvorburger@montage-welt.ch', 'j.krakau@firma.ch', 's.meier@buero.ch', 't.fust@fust.ch']) {
    assert.equal(html.includes(adresse), false, 'Adresse nicht mehr enthalten');
  }
  assert.doesNotMatch(html, /@montage-welt\.ch/);
});

test('Empfänger: Standardzustand ohne fest eingetragene Adresse, Fallback entfernt', () => {
  assert.match(html, /config: \{ email: '', absender: 'Montage Welt LagerTool' \}/);
  assert.doesNotMatch(html, /if \(!state\.config\.email\) state\.config\.email =/);
});

test('Tobias-Admin-Regel bleibt unverändert erhalten', () => {
  assert.match(html, /tobiasAdmins\.forEach\(tobias => \{ if \(!tobias\.admin\) tobias\.admin = true; \}\);/);
});
