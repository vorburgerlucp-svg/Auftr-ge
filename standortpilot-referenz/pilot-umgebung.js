// Umgebungsauswahl des Pilot-Frontends. Fail closed, keine automatische Ausweichverbindung.
//   lokal        -> ausschliesslich Firebase-Emulator (nur auf 127.0.0.1 / localhost)
//   testprojekt  -> montagewelt-test-2026 (nie von localhost aus)
//   produktion   -> wochenplanung-6b50a: in diesem Pilotbuild NICHT freigegeben (wird abgewiesen)
// Die Auswahl kommt ausschliesslich aus window.LAGERTOOL_FRONTEND_UMGEBUNG (vom Build gesetzt).
// Eingaben im Einstellungsformular werden NICHT verwendet.
(function (w) {
  const LOKALE_HOSTS = ['127.0.0.1', 'localhost'];
  const PROFILE = {
    lokal: {
      emulator: true,
      projectId: 'demo-lagertool',
      databaseURL: 'https://demo-lagertool-default-rtdb.firebaseio.com',
      apiKey: 'demo-local-key',
      appId: '1:0:web:local'
    },
    testprojekt: {
      emulator: false,
      projectId: 'montagewelt-test-2026',
      databaseURL: 'https://montagewelt-test-2026-default-rtdb.europe-west1.firebasedatabase.app',
      // Web-API-Key und App-ID werden erst in T3B mit der freigegebenen Web-App gesetzt. Leer = fail closed.
      apiKey: w.LAGERTOOL_TESTPROJEKT_API_KEY || '',
      appId: w.LAGERTOOL_TESTPROJEKT_APP_ID || ''
    },
    produktion: {
      emulator: false,
      projectId: 'wochenplanung-6b50a',
      databaseURL: 'https://wochenplanung-6b50a-default-rtdb.europe-west1.firebasedatabase.app',
      apiKey: '',
      appId: '',
      gesperrt: true
    }
  };

  // Reine Auswahl, testbar ohne Browser. Rueckgabe {ok, name, grund, ...profil}.
  // origin: Origin der ausgelieferten Seite. Testprojekt nur von einer explizit freigegebenen Origin aus.
  function aufloesen(deklariert, hostname, origin) {
    const host = String(hostname || '').toLowerCase();
    const name = String(deklariert || '').trim();
    if (LOKALE_HOSTS.includes(host)) {
      if (name && name !== 'lokal') return { ok: false, grund: 'lokal_nur_emulator' };
      return Object.assign({ ok: true, name: 'lokal' }, PROFILE.lokal);
    }
    if (!name) return { ok: false, grund: 'umgebung_nicht_gesetzt' };
    if (!Object.prototype.hasOwnProperty.call(PROFILE, name)) return { ok: false, grund: 'umgebung_unbekannt' };
    if (name === 'lokal') return { ok: false, grund: 'lokal_nur_auf_loopback' };
    const profil = PROFILE[name];
    if (profil.gesperrt) return { ok: false, grund: 'produktion_in_diesem_build_nicht_freigegeben' };
    const freigaben = Array.isArray(w.LAGERTOOL_FRONTEND_ORIGINS) ? w.LAGERTOOL_FRONTEND_ORIGINS : [];
    if (freigaben.length === 0) return { ok: false, grund: 'origin_keine_freigabe' };
    if (!freigaben.includes(String(origin || ''))) return { ok: false, grund: 'origin_nicht_freigegeben' };
    if (!profil.apiKey) return { ok: false, grund: 'api_key_fehlt' };
    return Object.assign({ ok: true, name: name }, profil);
  }

  w.lagertoolUmgebungAufloesen = aufloesen;
  w.lagertoolUmgebungProfil = function () {
    const loc = w.location || {};
    return aufloesen(w.LAGERTOOL_FRONTEND_UMGEBUNG, loc.hostname, loc.origin);
  };
})(window);
