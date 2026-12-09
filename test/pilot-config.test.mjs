// Worker-Konfiguration der Oberflaeche. Produktionsstandard bleibt erhalten; eine Testvorgabe
// (vorab gesetzt) wird nicht ueberschrieben, und die Freigabe akzeptiert nur die Produktionsadresse
// oder Loopback auf einer Loopback-Seite.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const PROD = 'https://auftragstool-ai.vorburgerluc-p.workers.dev';
const LOKAL = 'http://127.0.0.1:8787';
const quelle = readFileSync(new URL('../pilot-config.js', import.meta.url), 'utf8');

function lade({ vorgabe, seite = 'http://127.0.0.1:5500/monteur.html' } = {}) {
  const window = { location: new URL(seite) };
  if (vorgabe !== undefined) window.MONTEUR_TEST_WORKER_URL = vorgabe;
  vm.runInNewContext(quelle, { window, URL });
  return window;
}

test('ohne Testvorgabe gilt die Produktionsadresse (Auslieferung unveraendert)', () => {
  assert.equal(lade().MONTEUR_TEST_WORKER_URL, PROD);
});

test('eine vorab gesetzte lokale Testvorgabe wird nicht ueberschrieben', () => {
  assert.equal(lade({ vorgabe: LOKAL }).MONTEUR_TEST_WORKER_URL, LOKAL);
});

test('lokale Adresse ist nur auf einer Loopback-Seite freigegeben', () => {
  const w = lade({ vorgabe: LOKAL });
  assert.equal(w.lagertoolPilotWorkerAllowed(LOKAL), true);
  const fremd = lade({ vorgabe: LOKAL, seite: 'https://vorburgerlucp-svg.github.io/Auftr-ge/' });
  assert.equal(fremd.lagertoolPilotWorkerAllowed(LOKAL), false);
});

test('fremde Hosts und Klartext-Produktion werden abgelehnt', () => {
  const w = lade();
  assert.equal(w.lagertoolPilotWorkerAllowed('https://evil.example.com'), false);
  assert.equal(w.lagertoolPilotWorkerAllowed('http://auftragstool-ai.vorburgerluc-p.workers.dev'), false);
  assert.equal(w.lagertoolPilotWorkerAllowed(PROD), true);
});
