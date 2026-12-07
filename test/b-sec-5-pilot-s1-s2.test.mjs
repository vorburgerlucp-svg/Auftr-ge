// B-SEC-5: Nachweis am aktuellen Release-Kandidaten (Repo-Frontend) für die Pilot-Anforderungen S1 und S2.
// Die historischen Pilot-Tests (test/frontend-umgebung-t3a.test.mjs) bleiben unverändert; ihr Quellcommit fehlt lokal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const pilot = readFileSync(new URL('../office-pilot.html', import.meta.url), 'utf8');

test('S1: index.html enthält keine Produktionskennung, Produktions-URL oder Produktions-Schlüssel', () => {
  for (const kennung of ['wochenplanung-6b50a', 'AIzaSyBwCjK7nzs8BV3GyFTouVFK16aUWGTntu4', '715914728927', 'vorburgerluc-p.workers.dev']) {
    assert.equal(html.includes(kennung), false, `Produktionskennung im Quelltext: ${kennung}`);
  }
});

test('S1: Firebase-Verbindung ist nur für den lokalen Emulator-Testlauf zulässig', () => {
  const start = html.indexOf('function initFirebase(');
  const rumpf = html.slice(start, html.indexOf('function startFirebaseListener', start));
  assert.match(rumpf, /if \(!lokalTest\) throw/);
  assert.doesNotMatch(rumpf, /produktiv/);
});

test('S1: Büro-Oberfläche (office-pilot.html) enthält keine Produktionskennung', () => {
  for (const kennung of ['wochenplanung-6b50a', 'AIzaSy', 'vorburgerluc-p.workers.dev']) {
    assert.equal(pilot.includes(kennung), false, kennung);
  }
});

test('S2: Worker-Aufrufe der Büro-Oberfläche verfolgen keine Weiterleitung', () => {
  const start = html.indexOf('async function bzCall(');
  const rumpf = html.slice(start, html.indexOf('\n}\n', start));
  assert.match(rumpf, /redirect: 'error'/);
});

test('S2: Anmeldung und Admin-Abfrage verfolgen keine Weiterleitung', () => {
  assert.match(html, /\/app\/office\/admins', \{ cache: 'no-store', credentials: 'omit', redirect: 'error' \}/);
  const i = html.indexOf("'/app/office/anmelden', {");
  assert.match(html.slice(i, i + 250), /redirect: 'error'/);
});

test('S2: kein Fallback auf eine feste Worker-Adresse', () => {
  assert.doesNotMatch(html, /\|\|\s*'https:\/\/[a-z0-9.-]+\.workers\.dev'/);
  assert.doesNotMatch(html, /workers\\.dev\/i\.test/);
});
