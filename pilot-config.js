// Produktive Worker-Adresse (LagerTool V1.0). Büro- und Monteur-Oberfläche sprechen den produktiven Worker an.
// Die frühere Pilot-Adresse ist entfernt: Sie hatte fremde Daten und war nur für die Pilotphase vorgesehen.
// Lokale Testläufe auf 127.0.0.1 bleiben möglich (Browser-Umleitung in den E2E-Tests).
// Testvorgabe: ein vorab gesetzter Wert (E2E-Shim: 127.0.0.1) bleibt erhalten. Ohne Vorgabe gilt nur die
// Produktionsadresse. Testlaeufe pruefen die wirksame Adresse nach dem Laden und brechen bei Abweichung ab.
window.MONTEUR_TEST_WORKER_URL = window.MONTEUR_TEST_WORKER_URL || 'https://auftragstool-ai.vorburgerluc-p.workers.dev';

window.lagertoolPilotWorkerAllowed = function(value) {
  try {
    const u = new URL(value);
    if (u.origin === 'https://auftragstool-ai.vorburgerluc-p.workers.dev') return u.protocol === 'https:';
    return u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname) &&
      ['127.0.0.1', 'localhost'].includes(window.location.hostname);
  } catch { return false; }
};