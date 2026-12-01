// Nur Pilot-Testphase. Nur isolierter Test-Worker; niemals produktiven Worker verwenden.
// Nur in diesem GitHub-Pilotbranch. Niemals in den produktiven main-Branch uebernehmen.
// Kein Standard-Worker: die Adresse muss ausdruecklich gesetzt werden (lokal oder fuer den freigegebenen Cloud-Pilot).
// Ohne Setzung bleibt die Anmeldung gesperrt und es wird keine Cloud-Adresse verwendet.
window.MONTEUR_TEST_WORKER_URL = window.MONTEUR_TEST_WORKER_URL || '';

// EXAKTE Freigabeliste der Testworker-Origins (https://host, ohne Pfad). Leer = fail closed.
// Wird erst in T3B mit der konkret deployten Testworker-Adresse gesetzt. Keine Platzhalter, keine Muster.
window.LAGERTOOL_TESTWORKER_ORIGINS = window.LAGERTOOL_TESTWORKER_ORIGINS || [];

// Gesperrt, auch wenn jemand sie in die Freigabeliste schreibt: der produktive Worker.
const LAGERTOOL_GESPERRTE_ORIGINS = ['https://auftragstool-ai.vorburgerluc-p.workers.dev'];

// Prueft eine Worker-Adresse. Rueckgabe {ok, origin, modus, grund}. Keine dynamische Umleitung, keine Muster.
window.lagertoolWorkerUrlPruefen = function (value) {
  let u;
  try { u = new URL(String(value || '')); } catch (_) { return { ok: false, grund: 'ungueltige_url' }; }
  if (u.username || u.password) return { ok: false, grund: 'zugangsdaten_in_url' };
  if (u.search || u.hash) return { ok: false, grund: 'query_oder_fragment' };
  if (u.pathname !== '/') return { ok: false, grund: 'pfad_nicht_erlaubt' };
  const seitenHostLokal = ['127.0.0.1', 'localhost'].includes(window.location.hostname);
  const zielLokal = ['127.0.0.1', 'localhost'].includes(u.hostname);
  if (u.protocol === 'http:') {
    // Lokaler Entwicklungsworker: nur von einer lokalen Seite aus und nur mit Port.
    if (seitenHostLokal && zielLokal && u.port) return { ok: true, origin: u.origin, modus: 'lokal' };
    return { ok: false, grund: 'http_nur_lokal' };
  }
  if (u.protocol !== 'https:') return { ok: false, grund: 'protokoll' };
  if (u.port) return { ok: false, grund: 'port_nicht_erlaubt' };
  if (LAGERTOOL_GESPERRTE_ORIGINS.includes(u.origin)) return { ok: false, grund: 'produktionsworker_gesperrt' };
  const freigaben = Array.isArray(window.LAGERTOOL_TESTWORKER_ORIGINS) ? window.LAGERTOOL_TESTWORKER_ORIGINS : [];
  if (freigaben.length === 0) return { ok: false, grund: 'keine_freigabe' };
  if (!freigaben.includes(u.origin)) return { ok: false, grund: 'nicht_freigegeben' };
  return { ok: true, origin: u.origin, modus: 'testworker' };
};

window.lagertoolPilotWorkerAllowed = function (value) {
  return window.lagertoolWorkerUrlPruefen(value).ok;
};
