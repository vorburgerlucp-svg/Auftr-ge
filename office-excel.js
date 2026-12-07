// P7 Excel-Abgleich (Büro-Oberfläche). Ablauf: Datei wählen → lokal einlesen → Wochenplan erkennen → prüfen →
// Vorschau (POST /app/admin/planning/excel-abgleich, schreibt nichts) → ausdrückliche Bestätigung →
// Übernahme (POST /app/admin/excel/anwenden, eine requestId je Vorschau) → Ergebnisprotokoll → Nachprüfung.
// Keine Löschungen, keine Überschreibung bestehender Einträge, keine externe Übertragung der Datei.
(function (global) {
  'use strict';
  const C = global.OfficeExcelCore;
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n; };
  const btn = (text, fn, cls = 'wp-btn') => { const b = el('button', text, cls); b.type = 'button'; b.onclick = fn; return b; };
  const sitzung = () => (typeof bzSession !== 'undefined' && bzSession) || null;
  const bzRuf = (...a) => (typeof bzCall === 'function' ? bzCall(...a) : Promise.reject({ code: 'nicht_verbunden' }));

  let zustand = null;     // { datei, von, bis, zeilen, antwort, gruppen, namen, requestId, laeuft }
  let wurzel = null;

  const FEHLER_DATEI = {
    datei_zu_gross: 'Die Datei ist größer als 2 MB.',
    datei_leer: 'Die Datei ist leer.',
    kein_xlsx: 'Die Datei ist kein XLSX (nur Excel-Arbeitsmappen werden gelesen).',
    bibliothek_fehlt: 'Die Excel-Bibliothek ist nicht geladen. Bitte die Seite neu laden.',
    kein_blatt: 'Die Arbeitsmappe enthält kein Blatt.',
    kein_wochenplan: 'Kein Wochenplan erkannt: Die Kopfzeile braucht mindestens eine Datumsangabe (JJJJ-MM-TT oder TT.MM.JJJJ).',
    zu_viele_zeilen: 'Zu viele Einsatzzeilen (max. 2000).',
    kein_zeitraum: 'Kein gültiger Zeitraum in der Datei.',
    zeitraum_ungueltig: 'Der Zeitraum der Datei ist größer als 62 Tage.',
  };
  const GRUND = {
    monteur_unbekannt: 'Monteur im Mandanten nicht gefunden oder inaktiv',
    baustelle_unbekannt: 'Baustelle nicht im Mandanten gefunden',
    nicht_eindeutig_zugeordnet: 'Monteur oder Baustelle nicht eindeutig',
    doppelt_im_import: 'Gleicher Einsatz zweimal in der Datei',
    mehrere_einsaetze_am_tag: 'Mehrere Einsätze desselben Monteurs am selben Tag: nur einer wird übernommen',
    exists_on_server: 'Platz inzwischen belegt (andere Änderung im LagerTool)',
    changed_on_server: 'Eintrag inzwischen geändert',
    employee_not_found: 'Monteur nicht gefunden',
    site_not_found: 'Baustelle nicht gefunden',
    destination_occupied: 'Platz belegt',
    key_maid_mismatch: 'Schlüssel passt nicht zum Monteur',
    ferien_geschuetzt: 'Ferienantrag: nicht überschreibbar',
    fahrzeug_service_geschuetzt: 'Fahrzeug im Service',
    zeitkonflikt: 'Zeitüberschneidung mit bestehendem Einsatz',
    doppelte_baustelle: 'Doppelte Baustelle am Tag',
    zeit_fehlt: 'Einsatzzeit fehlt',
  };
  const GEAENDERT_TEXT = {
    andere_einsatzzeit: 'Andere Einsatzzeit als im LagerTool',
    anderer_monteur: 'Anderer Monteur im LagerTool',
    planungskollision: 'Monteur am selben Tag anderswo eingeplant',
    doppelte_baustelle: 'Baustelle mehrfach mit gleicher Auftragsnummer',
    mehrdeutige_baustelle: 'Auftragsnummer mehreren Baustellen zugeordnet',
  };

  function neueRequestId() {
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    return 'req-' + [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  const namenVon = (liste, id) => (liste || []).find(x => String(x.id) === String(id))?.name || ('ID ' + id);

  function fehlerText(e) {
    if (!e) return 'Unbekannter Fehler.';
    const c = e.code || 'fehler';
    if (c === 'abgelehnt') return 'Übernahme abgelehnt. Es wurde nichts geschrieben.';
    if (c === 'import_offen') return 'Ein anderer Import ist noch offen. Bitte zuerst abschließen lassen.';
    if (c === 'nicht_umgeschaltet') return 'Die Planung ist für diesen Mandanten noch nicht umgeschaltet.';
    if (c === 'forbidden') return 'Keine Berechtigung für Planungsänderungen.';
    if (c === 'planung_wartung') return 'Die Planung ist gerade eingefroren (Wartung).';
    if (c === 'kompensation_offen') return 'Der Import konnte nicht vollständig zurückgenommen werden. Er bleibt zur Nachprüfung offen.';
    if (c === 'bestand_geaendert') return 'Der Bestand hat sich geändert. Es wurde zurückgenommen.';
    if (c === 'version_konflikt') return 'Der Datensatz wurde inzwischen geändert.';
    return 'Fehler: ' + c + (e.status ? ' (HTTP ' + e.status + ')' : '');
  }

  // Anzeige-Hilfen (rein lokal): Zeile mit Datum, Monteur, Baustelle, Zeit und Grund.
  function tabelle(spalten, zeilen) {
    const t = el('table', null, 'au-tabelle');
    const kopf = el('tr'); spalten.forEach(s => kopf.append(el('th', s))); t.append(el('thead')); t.tHead.append(kopf);
    const body = el('tbody');
    for (const z of zeilen) { const tr = el('tr'); z.cells.forEach(c => tr.append(el('td', c))); body.append(tr); }
    t.append(body);
    return t;
  }
  const zeitText = z => (z.startzeit && z.endzeit) ? `${z.startzeit}–${z.endzeit}` : (z.von && z.bis ? `${z.von}–${z.bis}` : '—');

  function setStatus(text, art) {
    const s = wurzel && wurzel.querySelector('#excel-status');
    if (s) { s.textContent = text; s.className = 'au-ok' + (art === 'fehler' ? ' au-fehler' : ''); }
  }

  // Wochenplan-Zeilen des Servers prüfen: jede Zeile hat Datum, Monteur, Baustelle; die Zeitangaben sind optional.
  function vorschauRendern() {
    const box = wurzel.querySelector('#excel-vorschau');
    box.textContent = '';
    if (!zustand || !zustand.antwort) return;
    const g = zustand.gruppen, namen = zustand.namen;
    const zus = el('div', null, 'au-leiste');
    const kacheln = [
      ['Neu, übernehmbar', g.neu.length],
      ['Abweichend (Zeit wird angepasst oder nur Hinweis)', g.geaendert.length],
      ['Unverändert', g.unveraendert.length],
      ['Nicht zuordenbar', g.nichtZuordenbar.length],
      ['Nicht übernommen', g.nichtUebernommen.length],
      ['Nur im LagerTool', g.nurImLagertool.length],
      ['Fehlende Kapazität', g.kapazitaet.length],
    ];
    kacheln.forEach(([t, n]) => zus.append(el('span', `${t}: ${n}`, 'au-meta')));
    box.append(el('p', 'Vorschau: Es wurde nichts geschrieben. Gelesene Zeilen: ' + zustand.zeilen.length + '.', 'notice'), zus);

    // Zeiten der übernehmbaren Änderungen (gleicher Schlüssel wie die Übernahme: Datum, Monteur, Baustelle).
    const zeitenNach = new Map(zustand.antwort.planChanges.map(c => [`${c.date}|${c.value.maId}|${c.value.bsId}`, c.value]));
    const aufgaben = g.neu.map(z => {
      const v = zeitenNach.get(`${z.datum}|${z.monteurId}|${z.bsId}`) || {};
      return { cells: [z.datum, namenVon(namen.monteure, z.monteurId), namenVon(namen.baustellen, z.bsId), z.auftrag || '—', v.startzeit && v.endzeit ? `${v.startzeit}–${v.endzeit}` : '—', 'übernehmbar'] };
    });
    box.append(el('h3', `Neue Einträge (${g.neu.length})`));
    box.append(g.neu.length ? tabelle(['Datum', 'Monteur', 'Baustelle', 'Auftrag', 'Zeit', 'Status'], aufgaben) : el('p', 'Keine neuen Einträge.', 'notice'));

    box.append(el('h3', `Abweichungen – werden nicht automatisch geändert (${g.geaendert.length})`));
    box.append(g.geaendert.length ? tabelle(['Datum', 'Monteur', 'Baustelle', 'Auftrag', 'Hinweis', 'Grund'],
      g.geaendert.map(z => ({ cells: [z.datum, namenVon(namen.monteure, z.monteurId), namenVon(namen.baustellen, z.bsId), z.auftrag || '—', GEAENDERT_TEXT[z.status] || z.status, (z.grund || '').replace(/\d{7,}/g, id => namenVon(namen.monteure, id))] })))
      : el('p', 'Keine Abweichungen.', 'notice'));

    box.append(el('h3', `Nicht eindeutig zuordenbar (${g.nichtZuordenbar.length})`));
    box.append(g.nichtZuordenbar.length ? tabelle(['Datum', 'Monteur (Datei)', 'Text (Datei)', 'Grund'],
      g.nichtZuordenbar.map(u => ({ cells: [u.datum, u.monteurName, u.text, u.grund] }))) : el('p', 'Alle Zeilen eindeutig zugeordnet.', 'notice'));

    box.append(el('h3', `Nicht übernommen (${g.nichtUebernommen.length})`));
    box.append(g.nichtUebernommen.length ? tabelle(['Datum', 'Monteur', 'Baustelle', 'Grund'],
      g.nichtUebernommen.map(u => ({ cells: [u.datum, namenVon(namen.monteure, u.maId), namenVon(namen.baustellen, u.bsId), GRUND[u.grund] || u.grund] }))) : el('p', 'Keine.', 'notice'));

    box.append(el('h3', `Nur im LagerTool (${g.nurImLagertool.length}) – bleibt unverändert`));
    box.append(g.nurImLagertool.length ? tabelle(['Datum', 'Monteur', 'Baustelle'],
      g.nurImLagertool.map(z => ({ cells: [z.datum, namenVon(namen.monteure, z.monteurId), namenVon(namen.baustellen, z.bsId)] }))) : el('p', 'Keine.', 'notice'));

    // Betroffene Baustellen und Monteure aus der Übernahmeliste
    const bs = [...new Set(zustand.antwort.planChanges.map(c => c.value.bsId))];
    const ma = [...new Set(zustand.antwort.planChanges.map(c => c.value.maId))];
    box.append(el('p', `Betroffene Baustellen: ${bs.map(id => namenVon(namen.baustellen, id)).join(', ') || '—'}. Betroffene Monteure: ${ma.map(id => namenVon(namen.monteure, id)).join(', ') || '—'}. Fahrzeuge: keine Änderung in diesem Import.`, 'notice'));

    // Bestätigung und Übernahme
    const n = zustand.antwort.planChanges.length;
    const neu = zustand.antwort.planChanges.filter(c => c.expected === null).length;
    const zeitNeu = n - neu;
    const beschr = `${neu} neue Einträge und ${zeitNeu} Zeitanpassungen`;
    const box2 = el('div', null, 'au-formular');
    const cb = el('input'); cb.type = 'checkbox'; cb.id = 'excel-bestaetigt';
    const lab = el('label'); lab.append(cb, document.createTextNode(` Ich habe die Vorschau geprüft: ${beschr} werden übernommen. Nichts wird gelöscht; geänderte Einträge werden nur mit ihrem geprüften Vorzustand geschrieben.`));
    const go = btn(n ? `Übernehmen (${beschr})` : 'Nichts zu übernehmen', () => uebernehmen(), 'wp-btn au-primaer');
    go.disabled = !n;
    cb.onchange = () => { go.disabled = !(n && cb.checked) || zustand.laeuft; };
    box2.append(lab, go);
    box.append(box2);
    zustand.gehen = go;
  }

  async function ladeNamen(von, bis) {
    const p = await bzRuf('GET', `/app/admin/planning?from=${encodeURIComponent(von)}&to=${encodeURIComponent(bis)}`);
    return {
      monteure: (p.employees || []).map(e => ({ id: e.id, name: e.name })),
      baustellen: (p.sites || []).map(s => ({ id: s.id, name: s.name })),
    };
  }

  async function datei(file) {
    zustand = null;
    setStatus('');
    wurzel.querySelector('#excel-vorschau').textContent = '';
    wurzel.querySelector('#excel-protokoll').textContent = '';
    if (!file) return;
    if (!sitzung()) { setStatus('Bitte zuerst anmelden.', 'fehler'); return; }
    if (file.size > C.MAX_BYTES) { setStatus(FEHLER_DATEI.datei_zu_gross, 'fehler'); return; }
    setStatus('Datei wird lokal gelesen …');
    try {
      const r = C.xlsxZeilenLesen(await file.arrayBuffer(), global.XLSX);
      if (!r.ok) return setStatus(FEHLER_DATEI[r.fehler] || r.fehler, 'fehler');
      // Sperre für TEST-Wochenpläne und unklare Sync-Dateien: kein Vergleich, keine Vorschau, keine Übernahme.
      const sperre = C.importSperre(file.name, r.sync);
      if (sperre) return setStatus(sperre, 'fehler');
      const w = C.wochenplanAusTabelle(r.rows, r.blatt, new Date());
      if (!w.ok) return setStatus(FEHLER_DATEI[w.fehler] || w.fehler, 'fehler');
      const v = C.validiereZeilen(w.zeilen);
      const z = C.zeitraumFuer(v.von, v.bis);
      if (!z.ok) return setStatus(FEHLER_DATEI[z.fehler] || z.fehler, 'fehler');
      if (!v.zeilen.length) return setStatus('Keine gültigen Einsatzzeilen in der Datei.', 'fehler');
      setStatus(`Wochenplan erkannt (Blatt „${r.blatt}“): ${v.zeilen.length} Zeilen, ${z.von} bis ${z.bis}. Prüfung läuft …`);
      const antwort = await bzRuf('POST', '/app/admin/planning/excel-abgleich', { from: z.von, to: z.bis, wochenplan: v.zeilen });
      const namen = await ladeNamen(z.von, z.bis);
      zustand = { datei: file.name, von: z.von, bis: z.bis, zeilen: v.zeilen, antwort, gruppen: C.abgleichGruppen(antwort), namen, requestId: null, laeuft: false };
      const hinweise = (w.jahrAngenommen ? ' Jahr fehlt in der Kopfzeile: Jahr aus der Nähe zum heutigen Datum angenommen, bitte prüfen.' : '')
        + (v.fehler.length ? ` ${v.fehler.length} Zeilen ungültig und nicht berücksichtigt.` : '');
      setStatus(`Vorschau für „${file.name}“.` + hinweise, v.fehler.length ? 'fehler' : null);
      vorschauRendern();
    } catch (e) {
      setStatus(fehlerText(e), 'fehler');
    }
  }

  async function uebernehmen() {
    if (!zustand || zustand.laeuft || !zustand.antwort.planChanges.length) return;
    zustand.laeuft = true;
    if (zustand.gehen) zustand.gehen.disabled = true;
    // Eine requestId je Vorschau: ein wiederholter Klick nach Netzwerkfehler ist dadurch idempotent.
    zustand.requestId = zustand.requestId || neueRequestId();
    const protokoll = wurzel.querySelector('#excel-protokoll');
    protokoll.textContent = '';
    const ausgabe = (zeile, art) => protokoll.append(el('p', zeile, art === 'fehler' ? 'au-fehler' : 'au-ok'));
    try {
      const r = await bzRuf('POST', '/app/admin/excel/anwenden', { requestId: zustand.requestId, planChanges: zustand.antwort.planChanges, bestand: [] });
      ausgabe(r.duplicate ? 'Diese Vorschau war bereits übernommen. Es wurde nichts zusätzlich geschrieben.' : `Übernahme abgeschlossen. Neue Einträge: ${zustand.antwort.planChanges.length}.`);
      ausgabe(`Vorgangsnummer: ${zustand.requestId}`);
      ausgabe('Keine Einträge gelöscht, keine bestehenden Einträge geändert.');
      zustand.uebernommen = true;
    } catch (e) {
      const ab = e && e.daten && e.daten.abgelehnt;
      ausgabe(fehlerText(e), 'fehler');
      if (ab && ab.length) ab.forEach(x => ausgabe(`• ${x.date || x.datum || ''} ${x.key || ''}: ${GRUND[x.grund] || x.grund}`, 'fehler'));
      ausgabe('Es wurde nichts geschrieben. Bitte die Vorschau neu erstellen.', 'fehler');
      zustand.requestId = null;
    } finally {
      zustand.laeuft = false;
    }
    await nachpruefen();
  }

  // Nachprüfung: die Vorschau wird nach der Übernahme neu berechnet und zeigt den neuen Stand.
  async function nachpruefen() {
    if (!zustand) return;
    const protokoll = wurzel.querySelector('#excel-protokoll');
    try {
      const antwort = await bzRuf('POST', '/app/admin/planning/excel-abgleich', { from: zustand.von, to: zustand.bis, wochenplan: zustand.zeilen });
      const g = C.abgleichGruppen(antwort);
      protokoll.append(el('p', `Nachprüfung: ${g.neu.length} weitere neue Einträge, ${g.unveraendert.length} unverändert.`, 'notice'));
      zustand.antwort = antwort;
      zustand.gruppen = g;
      zustand.requestId = null;
      vorschauRendern();
    } catch (e) {
      protokoll.append(el('p', 'Nachprüfung fehlgeschlagen: ' + fehlerText(e), 'au-fehler'));
    }
  }

  function aufbau() {
    wurzel.textContent = '';
    wurzel.append(
      el('p', 'Vorschau verändert nichts. Die Übernahme erfolgt erst nach ausdrücklicher Bestätigung und legt nur fehlende Einträge an. Bestehende oder abweichende Einträge bleiben unangetastet.', 'notice'),
      (() => { const i = el('input'); i.type = 'file'; i.accept = '.xlsx'; i.id = 'office-excel-datei'; i.onchange = () => datei(i.files && i.files[0]); const l = el('label', null, 'au-feld'); l.append(el('span', 'Wochenplan (XLSX)'), i); return l; })(),
    );
    const st = el('div', '', 'au-meta'); st.id = 'excel-status';
    const vo = el('div'); vo.id = 'excel-vorschau';
    const pr = el('div'); pr.id = 'excel-protokoll';
    const erg = el('div'); erg.id = 'office-excel-ergebnis';
    erg.append(st, vo, pr);
    wurzel.append(erg);
  }

  function init() {
    wurzel = document.getElementById('excel-inhalt');
    if (!wurzel || wurzel.dataset.bereit === '1') return;
    wurzel.dataset.bereit = '1';
    aufbau();
  }

  function laden() {
    if (!wurzel) init();
    if (!wurzel) return;
    if (!sitzung()) setStatus('Bitte zuerst anmelden.', 'fehler');
  }

  global.OfficeExcel = { laden, init, _test: { neueRequestId, fehlerText } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window);
