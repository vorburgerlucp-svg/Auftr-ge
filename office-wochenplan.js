// Büro-Hauptansicht „Wochenplanung“ (P1/P2). Stellt die Wochenmatrix aus office-wochenmatrix.js dar.
// Lesend: holt den Planstand über GET /app/admin/planning. Keine Schreibaktion in dieser Ansicht.
// Abhängigkeiten (werden von office-pilot.html vorher geladen): bzCall, bzSession, wochenmatrix.
(function (global) {
  'use strict';
  let wpMontag = null, wpStandort = '', wpMitWochenende = false, wpDaten = null, wpFehler = null, wpEpoch = 0;

  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = String(text); if (cls) n.className = cls; return n; };
  const iso = d => d.toISOString().slice(0, 10);
  const addTage = (isoDatum, n) => { const d = new Date(isoDatum + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const montagVon = datum => { const d = new Date(datum + 'T12:00:00Z'); return addTage(datum, -((d.getUTCDay() + 6) % 7)); };
  const datumDe = isoDatum => { const [y, m, t] = isoDatum.split('-'); return t + '.' + m + '.' + y; };
  const heuteIso = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date());

  function kwText(montag) {
    const kw = global.wochenmatrix.kalenderwoche(montag);
    return 'KW ' + kw.kw + ' · ' + datumDe(montag) + ' – ' + datumDe(addTage(montag, 6));
  }

  // Lädt den Planstand der gewählten Woche. Ein veralteter Lauf (Woche gewechselt, Abmeldung) wird verworfen.
  async function wpLaden() {
    if (!wpMontag) wpMontag = montagVon(heuteIso());
    const epoch = ++wpEpoch, montag = wpMontag;
    wpFehler = null;
    wpRender();
    try {
      // Fenster mit drei Tagen Kontext vor und nach der Woche: Baustellen über die KW-Grenze bleiben durchgehend.
      const daten = await bzCall('GET', '/app/admin/planning?from=' + addTage(montag, -3) + '&to=' + addTage(montag, 9));
      if (epoch !== wpEpoch) return;
      wpDaten = daten;
    } catch (e) {
      if (epoch !== wpEpoch) return;
      wpDaten = null;
      wpFehler = e && e.code === 'session_changed' ? null : 'Planung konnte nicht geladen werden. Bitte erneut versuchen.';
    }
    wpRender();
  }

  function aufbereiten() {
    const d = wpDaten;
    const mitarbeiter = (d.employees || []).filter(m => m.monteur !== false);
    const standorte = [...new Set(mitarbeiter.map(m => m.standort).filter(Boolean))].sort();
    const entries = d.entries || [];
    const ferien = entries.filter(e => e.entry && e.entry.status === 'ferien')
      .map(e => ({ maId: String(e.entry.maId), von: e.date, bis: e.date, typ: 'Ferien' }));
    const einsaetze = entries.filter(e => e.entry && e.entry.status !== 'ferien')
      .map(e => ({ datum: e.date, maId: String(e.entry.maId), bsId: String(e.entry.bsId), status: e.entry.status || 'excel' }));
    // Einsätze der Woche werden dargestellt; Einsätze der Nachbartage (KW-Grenze) dienen nur der Segmentierung.
    const wocheEnde = addTage(wpMontag, 6);
    const inWoche = e => e.datum >= wpMontag && e.datum <= wocheEnde;
    const wochenEinsaetze = einsaetze.filter(inWoche);
    const matrix = global.wochenmatrix.baueWochenmatrix({
      von: wpMontag, mitWochenende: wpMitWochenende, monteure: mitarbeiter.map(m => ({ id: m.id, name: m.name, standort: m.standort })),
      baustellen: d.sites || [], eintraege: wochenEinsaetze, kontext: einsaetze.filter(e => !inWoche(e)),
      abwesenheiten: ferien, standort: wpStandort || null,
    });
    // Baustellen ohne Einsatz in dieser Woche: nicht disponiert (sichtbar, nichts wird gelöscht).
    const belegt = new Set(wochenEinsaetze.map(e => e.bsId));
    const nichtDisponiert = (d.sites || []).filter(s => !belegt.has(String(s.id)));
    return { matrix, standorte, nichtDisponiert, sites: d.sites || [] };
  }

  function wpRender() {
    const box = document.getElementById('wp-inhalt');
    if (!box) return;
    box.replaceChildren();
    const kopf = document.getElementById('wp-kw');
    if (kopf) kopf.textContent = wpMontag ? kwText(wpMontag) : '';
    if (!bzSession) {
      // Anmeldung direkt in der Wochenplanung: nach dem Start ist dies die erste Ansicht.
      const form = el('form', null, 'wp-anmeldung');
      form.onsubmit = e => { e.preventDefault(); global.bzAnmelden(); };
      form.append(el('h3', 'Büro-Anmeldung'), el('p', 'Nur berechtigte Büromitarbeiter sehen die Wochenplanung.', 'wp-hinweis'));
      const name = el('input'); name.type = 'text'; name.id = 'bz-wp-login-name'; name.placeholder = 'Name'; name.autocomplete = 'username';
      const pin = el('input'); pin.type = 'password'; pin.id = 'bz-wp-login-pin'; pin.placeholder = 'PIN'; pin.maxLength = 4; pin.inputMode = 'numeric'; pin.autocomplete = 'current-password';
      const knopf = el('button', 'Anmelden', 'btn btn-primary'); knopf.type = 'submit';
      form.append(name, pin, knopf);
      if (typeof bzMeldung !== 'undefined' && bzMeldung) form.append(el('p', bzMeldung, 'wp-fehler'));
      box.append(form);
      return;
    }
    if (wpFehler) { box.append(el('p', wpFehler, 'wp-fehler')); return; }
    if (!wpDaten) { box.append(el('p', 'Planung wird geladen …', 'wp-hinweis')); return; }

    const { matrix, standorte, nichtDisponiert, sites } = aufbereiten();
    const standortSel = document.getElementById('wp-standort');
    if (standortSel && standortSel.options.length !== standorte.length + 1) {
      standortSel.replaceChildren(new Option('Alle Standorte', ''), ...standorte.map(s => new Option(s, s)));
      standortSel.value = wpStandort;
    }
    const summe = el('p', matrix.zeilen.length + ' Monteure · ' + matrix.konflikte + ' Konflikt(e) · ' + nichtDisponiert.length + ' Baustellen ohne Einsatz diese Woche', 'wp-summe');
    box.append(summe);

    const tabelle = el('table', null, 'wp-matrix');
    tabelle.setAttribute('aria-label', 'Wochenmatrix');
    const thead = el('thead'), kopfZeile = el('tr');
    kopfZeile.append(el('th', 'Monteur', 'wp-name'));
    for (const t of matrix.tage) kopfZeile.append(el('th', t.wochentag + ' ' + datumDe(t.datum), 'wp-tag'));
    thead.append(kopfZeile); tabelle.append(thead);
    const tbody = el('tbody');
    for (const z of matrix.zeilen) {
      const tr = el('tr', null, 'wp-zeile');
      const namen = el('th', null, 'wp-name');
      namen.append(el('span', z.monteur.name, 'wp-mname'));
      if (z.monteur.standort) namen.append(el('span', z.monteur.standort, 'wp-standort'));
      tr.append(namen);
      for (const c of z.zellen) tr.append(zelleRendern(c));
      tbody.append(tr);
    }
    tabelle.append(tbody);
    box.append(tabelle);

    box.append(legende());
    box.append(nichtDisponiertBox(nichtDisponiert));
    global.wpSites = sites;
  }

  function zelleRendern(c) {
    const td = el('td', null, 'wp-zelle wp-' + c.status);
    if (c.status === 'frei') { td.append(el('span', 'frei', 'wp-frei')); return td; }
    if (c.status === 'abwesend' && !c.eintraege.length) { td.append(el('span', c.abwesend || 'Abwesenheit', 'wp-abw')); return td; }
    if (c.abwesend) td.append(el('span', c.abwesend, 'wp-abw-klein'));
    for (const e of c.eintraege) {
      const bar = el('button', null, 'wp-einsatz' + (e.status === 'provisorisch' ? ' wp-prov' : ' wp-verb'));
      bar.type = 'button';
      bar.style.background = e.status === 'provisorisch' ? 'transparent' : e.farbe;
      bar.style.borderColor = e.farbe;
      bar.style.color = e.status === 'provisorisch' ? e.farbe : '#fff';
      if (c.segment === 'mitte' || c.segment === 'ende') bar.classList.add('wp-fortsetzung');
      if (c.segment === 'start' || c.segment === 'einzel' || !c.segment) bar.textContent = e.name;
      else bar.setAttribute('aria-label', e.name + ' (Fortsetzung)');
      bar.title = e.name + (e.status === 'provisorisch' ? ' · provisorisch (LagerTool)' : ' · verbindlich (Excel)');
      bar.onclick = () => baustelleZeigen(e.bsId);
      td.append(bar);
    }
    if (c.status === 'konflikt') td.append(el('span', 'Konflikt', 'wp-konflikt'));
    return td;
  }

  function baustelleZeigen(bsId) {
    const s = (global.wpSites || []).find(x => String(x.id) === String(bsId));
    const box = document.getElementById('wp-details');
    if (!box || !s) return;
    box.replaceChildren(el('h3', s.name));
    const liste = el('dl');
    for (const [k, v] of [['Auftragsnummer', s.auftragsnummer], ['Kunde', s.kunde], ['Adresse', s.adresse], ['Startzeit', s.startzeit], ['Planungsstatus', s.planungsstatus]]) {
      if (!v) continue;
      liste.append(el('dt', k), el('dd', v));
    }
    box.append(liste);
  }

  function legende() {
    const l = el('div', null, 'wp-legende');
    l.append(el('span', 'verbindlich (Excel)', 'wp-leg wp-verb-leg'), el('span', 'provisorisch (LagerTool)', 'wp-leg wp-prov-leg'),
      el('span', 'Ferien', 'wp-leg wp-abw-leg'), el('span', 'Konflikt', 'wp-leg wp-konflikt-leg'), el('span', 'frei', 'wp-leg wp-frei-leg'));
    return l;
  }

  function nichtDisponiertBox(liste) {
    const box = el('section', null, 'wp-nicht');
    box.append(el('h3', 'Baustellen ohne Einsatz in dieser Woche'));
    if (!liste.length) { box.append(el('p', 'Keine.', 'wp-hinweis')); return box; }
    const ul = el('ul');
    for (const s of liste) { const li = el('li'); const b = el('button', s.name + (s.dispoText ? ' – ' + s.dispoText : '')); b.type = 'button'; b.onclick = () => baustelleZeigen(s.id); li.append(b); ul.append(li); }
    box.append(ul);
    return box;
  }

  function wpNavi(delta) { wpMontag = addTage(wpMontag, 7 * delta); wpLaden(); }
  function wpHeute() { wpMontag = montagVon(heuteIso()); wpLaden(); }
  function wpStandortSetzen(v) { wpStandort = v; wpRender(); }
  function wpWochenendeSetzen(v) { wpMitWochenende = !!v; wpRender(); }
  function wpZuruecksetzen() { wpEpoch++; wpDaten = null; wpFehler = null; }

  wpRender(); // Start: ohne Sitzung zeigt die Ansicht direkt das Anmeldeformular.

  global.wochenplanBuero = { laden: wpLaden, navi: wpNavi, heute: wpHeute, standort: wpStandortSetzen, wochenende: wpWochenendeSetzen, zuruecksetzen: wpZuruecksetzen, anzeigen: wpRender };
})(window);
