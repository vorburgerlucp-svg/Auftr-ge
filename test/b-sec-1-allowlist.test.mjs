// B-SEC-1 / W2: Die Büro-Oberfläche darf ohne Freigabeliste (pilot-config.js) keinen Worker freigeben.
// Frühere Rückfallregel ließ jede *.workers.dev-Adresse zu. Dieser Test sperrt genau diese Regel.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('W2: index.html enthält keine pauschale workers.dev-Rückfreigabe mehr', () => {
  const zeile = html.split('\n').find(l => l.startsWith('const BZ_PILOT_WORKER_OK'));
  assert.ok(zeile, 'Zeile BZ_PILOT_WORKER_OK nicht gefunden');
  assert.doesNotMatch(zeile, /workers/, 'Pauschale workers.dev-Regel darf nicht zurückkehren');
});

test('W2: ohne Freigabeliste ist kein Worker freigegeben (fail closed)', () => {
  const start = html.indexOf('const BZ_PILOT_WORKER_OK'), end = html.indexOf('\n', start);
  const zeile = html.slice(start, end);
  for (const url of ['https://irgendwas.workers.dev', 'https://auftragstool-ai.vorburgerluc-p.workers.dev']) {
    const ctx = vm.createContext({ window: { MONTEUR_TEST_WORKER_URL: url } });
    vm.runInContext(`const BZ_WORKER=window.MONTEUR_TEST_WORKER_URL;${zeile}`, ctx);
    assert.equal(vm.runInContext('BZ_PILOT_WORKER_OK', ctx), false, url);
  }
});
