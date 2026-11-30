// Produktive Worker-Adresse (LagerTool V1.0). Büro- und Monteur-Oberfläche sprechen den produktiven Worker an.
// Die frühere Pilot-Adresse ist entfernt: Sie hatte fremde Daten und war nur für die Pilotphase vorgesehen.
// Lokale Testläufe auf 127.0.0.1 bleiben möglich (Browser-Umleitung in den E2E-Tests).
window.MONTEUR_TEST_WORKER_URL = 'https://auftragstool-ai.vorburgerluc-p.workers.dev';

window.lagertoolPilotWorkerAllowed = function(value) {
  try {
    const u = new URL(value);
    if (u.origin === 'https://auftragstool-ai.vorburgerluc-p.workers.dev') return u.protocol === 'https:';
    return u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname) &&
      ['127.0.0.1', 'localhost'].includes(window.location.hostname);
  } catch { return false; }
};