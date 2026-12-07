// Büro-Ansicht „Kunden und Aufträge“ (P4). Stellt die Hierarchie Firma → Jahr → KW → Baustelle dar.
// Lesend: holt GET /app/admin/kunden (Baustellen-Bestand, Gruppierung im Backend, src/kunden-hierarchie.js).
// Keine Schreibaktion. Dublettenvorschläge werden nur angezeigt, nie automatisch zusammengeführt.
// Abhängigkeiten (werden von office-pilot.html vorher geladen): bzCall.
(function (global) {
  'use strict';

  // Reine Ansichtslogik: erzeugt eine flache Zeilenliste aus den Daten und dem Zustand „zugeklappt“.
  // Schlüssel: f:<firma>  j:<firma>:<jahr>  w:<firma>:<jahr>:<kw>. Standard ist offen.
  function ansichtZeilen(daten, zugeklappt) {
    const zu = zugeklappt instanceof Set ? zugeklappt : new Set(zugeklappt || []);
    const zeilen = [];
    for (const k of (daten && daten.kunden) || []) {
      const fk = 'f:' + k.schluessel;
      const firmaOffen = !zu.has(fk);
      zeilen.push({ typ: 'firma', key: fk, offen: firmaOffen, kunde: k, anzahl: k.anzahlBaustellen, label: k.kunde || k.schluessel });
      if (!firmaOffen) continue;
      for (const j of k.jahre) {
        const jk = 'j:' + k.schluessel + ':' + j.jahr;
        const jahrOffen = !zu.has(jk);
        zeilen.push({ typ: 'jahr', key: jk, offen: jahrOffen, jahr: j.jahr });
        if (!jahrOffen) continue;
        for (const w of j.kws) {
          const wk = 'w:' + k.schluessel + ':' + j.jahr + ':' + w.kw;
          const kwOffen = !zu.has(wk);
          zeilen.push({ typ: 'kw', key: wk, offen: kwOffen, jahr: j.jahr, kw: w.kw, montag: w.montag, anzahl: w.baustellen.length });
          if (!kwOffen) continue;
          for (const b of w.baustellen) zeilen.push({ typ: 'baustelle', key: 'b:' + b.id + ':' + j.jahr + ':' + w.kw, baustelle: b });
        }
      }
      if (k.ohneZeitraum && k.ohneZeitraum.length) {
        zeilen.push({ typ: 'ohne-zeitraum', key: 'z:' + k.schluessel, baustellen: k.ohneZeitraum });
      }
    }
    return zeilen;
  }

  // Kurzer Zeitraum-Text für eine Baustelle, z. B. „07.12.2026 – 25.12.2026“.
  function zeitraumText(b) {
    const de = iso => { if (!iso) return ''; const [y, m, t] = iso.split('-'); return t + '.' + m + '.' + y; };
    if (!b.von && !b.bis) return 'ohne Zeitraum';
    return de(b.von) + ' – ' + de(b.bis);
  }

  // Ob ein Dublettenvorschlag angezeigt werden soll (nur Vorschläge mit der Aktion „pruefen“).
  function dublettenAnzeige(daten) {
    return ((daten && daten.dubletten) || []).filter(d => d.aktion === 'pruefen');
  }

  // Felder, die das Büro über das Formular schreiben darf. Spiegelt die Whitelist im Backend (kundenEingabe).
  const KUNDE_FELDER = ['kunde', 'kundennummer', 'kundeAnsprechpartner', 'kundeTelefon', 'kundeEmail', 'kundeAdresse', 'kundeBemerkung'];
  const BS_FELDER = ['name', 'auftragsnummer', 'adresse', 'von', 'bis', 'requiredMonteurs', 'notiz'];
  const PFLICHT_NEU = ['name', 'kunde', 'von', 'bis'];

  // Request-Body aus Formularwerten. Neu: nur ausgefüllte Felder. Ändern: nur geänderte Felder.
  function kundenAenderung(werte, original, neu) {
    const out = {};
    for (const f of [...KUNDE_FELDER, ...BS_FELDER]) {
      const v = String(werte[f] ?? '').trim();
      if (neu) { if (v !== '') out[f] = v; continue; }
      const alt = String((original && original[f]) ?? '').trim();
      if (v !== alt) out[f] = v;
    }
    return out;
  }

  // Fehlende Pflichtfelder bei Neuanlage.
  function kundenPflichtFehlt(body, neu) {
    if (!neu) return [];
    return PFLICHT_NEU.filter(f => !body[f]);
  }

  // Backend-Fehlercodes in deutsche Meldungen.
  function kundenFehlerText(code) {
    const map = {
      baustelle_doppelt: 'Diese Baustelle existiert bereits (gleicher Kunde, Name und Zeitraum). Bitte bestehende Baustelle verwenden.',
      baustelle_nicht_gefunden: 'Die Baustelle wurde nicht gefunden. Bitte Ansicht neu laden.',
      zeitraum_fehlt: 'Zeitraum fehlt: Von- und Bis-Datum angeben.',
      zeitraum_ungueltig: 'Das Bis-Datum liegt vor dem Von-Datum.',
      von_ungueltig: 'Das Von-Datum ist ungültig.',
      bis_ungueltig: 'Das Bis-Datum ist ungültig.',
      name_fehlt: 'Baustellenname fehlt.',
      kunde_fehlt: 'Kundenname fehlt.',
      monteure_ungueltig: 'Monteurbedarf muss eine ganze Zahl von 0 bis 50 sein.',
      speichern_nicht_bestaetigt: 'Speichern konnte nicht bestätigt werden. Bitte Ansicht neu laden und prüfen.',
      forbidden: 'Keine Berechtigung für diese Aktion.',
      version_konflikt: 'Der Auftrag wurde inzwischen von einer anderen Person geändert. Bitte abbrechen und den Auftrag erneut öffnen, damit Ihre Eingabe gegen den aktuellen Stand geprüft wird.',
    };
    return map[code] || 'Speichern fehlgeschlagen. Bitte erneut versuchen.';
  }

  // Versionskonflikt: eigene Eingaben bleiben, Felder ohne eigene Änderung übernehmen den aktuellen Stand.
  // Liefert die zusammengeführten Werte und die Felder, die eine andere Person geändert hat (zur Anzeige).
  function konfliktZusammenfuehren(alt, aktuell, eingaben, felder) {
    const werte = {};
    const hinweise = [];
    for (const f of felder) {
      const a = String(alt[f] ?? '');
      const c = String(aktuell[f] ?? '');
      const e = String(eingaben[f] ?? '');
      if (a !== c) hinweise.push({ feld: f, aktuell: c, eigene: e, eigeneAenderung: e !== a });
      werte[f] = e !== a ? e : c;
    }
    return { werte, hinweise };
  }

  // Anzeigetext der Dokumentkategorie (Freigabe nach Kategorie, siehe src/documents-access.js).
  const KATEGORIE_TEXT = { intern: 'Nur Büro', baustelle: 'Baustelle', persoenlich: 'Persönlich' };
  function dokumentKategorieText(k) {
    return KATEGORIE_TEXT[k] || KATEGORIE_TEXT.intern;
  }

  const api = { ansichtZeilen, zeitraumText, dublettenAnzeige, kundenAenderung, kundenPflichtFehlt, kundenFehlerText, konfliktZusammenfuehren, dokumentKategorieText };
  global.officeKunden = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  // ---- Darstellung im Browser (nur wenn ein Dokument vorhanden ist) ----
  if (typeof document === 'undefined') return;

  let kdDaten = null, kdZu = new Set(), kdFehler = null, kdEpoch = 0, kdAuswahl = null, kdPlan = new Map();

  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = String(text); if (cls) n.className = cls; return n; };

  async function kdLaden() {
    const epoch = ++kdEpoch;
    kdFehler = null;
    kdRender();
    try {
      const daten = await bzCall('GET', '/app/admin/kunden');
      // Planstatus je Baustelle kommt aus dem Planstand; das kleine Fenster ist nur der Gültigkeitsrahmen der Abfrage.
      const plan = await bzCall('GET', '/app/admin/planning?from=' + kdHeuteMinus(-1) + '&to=' + kdHeuteMinus(1));
      if (epoch !== kdEpoch) return;
      kdDaten = daten;
      kdPlan = new Map(((plan && plan.sites) || []).map(s => [String(s.id), s]));
    } catch (e) {
      if (epoch !== kdEpoch) return;
      kdDaten = null;
      kdFehler = e && e.code === 'session_changed' ? null : 'Kunden konnten nicht geladen werden. Bitte erneut versuchen.';
    }
    kdRender();
  }

  // Hilfsfunktion: Datum heute plus n Tage (Ortszeit Schweiz), nur für die Statusabfrage.
  function kdHeuteMinus(n) {
    const d = new Date(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date()) + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  function kdUmschalten(key) {
    if (kdZu.has(key)) kdZu.delete(key); else kdZu.add(key);
    kdRender();
  }

  function kdRender() {
    const box = document.getElementById('kunden-inhalt');
    if (!box) return;
    box.textContent = '';
    const kopf = el('div', null, 'kd-kopf');
    const neuBtn = el('button', 'Neuer Auftrag', 'wp-btn kd-neu');
    neuBtn.type = 'button';
    neuBtn.onclick = () => kdFormular(null);
    kopf.appendChild(neuBtn);
    box.appendChild(kopf);
    if (kdFehler) { box.appendChild(el('p', kdFehler, 'wp-fehler')); return; }
    if (!kdDaten) { box.appendChild(el('p', 'Lade Kunden …', 'notice')); return; }
    const zeilen = ansichtZeilen(kdDaten, kdZu);
    const liste = el('div', null, 'kd-baum');
    for (const z of zeilen) {
      if (z.typ === 'firma') {
        const row = el('button', null, 'kd-zeile kd-firma');
        row.type = 'button';
        row.setAttribute('aria-expanded', String(z.offen));
        row.appendChild(el('span', z.offen ? '▾' : '▸', 'kd-pfeil'));
        row.appendChild(el('strong', z.label));
        row.appendChild(el('span', z.anzahl + (z.anzahl === 1 ? ' Baustelle' : ' Baustellen'), 'kd-meta'));
        if (z.kunde.kundennummer) row.appendChild(el('span', 'Nr. ' + z.kunde.kundennummer, 'kd-meta'));
        row.onclick = () => kdUmschalten(z.key);
        liste.appendChild(row);
        if (z.offen) liste.appendChild(kdStamm(z.kunde));
      } else if (z.typ === 'jahr' || z.typ === 'kw') {
        const row = el('button', null, z.typ === 'jahr' ? 'kd-zeile kd-jahr' : 'kd-zeile kd-kw');
        row.type = 'button';
        row.setAttribute('aria-expanded', String(z.offen));
        row.appendChild(el('span', z.offen ? '▾' : '▸', 'kd-pfeil'));
        row.appendChild(el('span', z.typ === 'jahr' ? String(z.jahr) : 'KW ' + z.kw, z.typ === 'jahr' ? 'kd-jahrtext' : 'kd-kwtext'));
        if (z.typ === 'kw') row.appendChild(el('span', z.anzahl + (z.anzahl === 1 ? ' Baustelle' : ' Baustellen'), 'kd-meta'));
        row.onclick = () => kdUmschalten(z.key);
        liste.appendChild(row);
      } else if (z.typ === 'baustelle') {
        const b = z.baustelle;
        const btn = el('button', null, 'kd-zeile kd-baustelle' + (b.fortsetzung ? ' kd-fortsetzung' : ''));
        btn.type = 'button';
        btn.appendChild(el('span', b.name, 'kd-bsname'));
        btn.appendChild(el('span', (b.fortsetzung ? 'Fortsetzung · ' : '') + zeitraumText(b), 'kd-meta'));
        if (b.auftragsnummer) btn.appendChild(el('span', 'Auftrag ' + b.auftragsnummer, 'kd-meta'));
        const p = kdPlan.get(b.id);
        if (p && p.dispoText) btn.appendChild(el('span', p.dispoText, 'kd-status'));
        btn.onclick = () => { kdAuswahl = b.id; kdDetail(b, p); };
        liste.appendChild(btn);
      } else if (z.typ === 'ohne-zeitraum') {
        liste.appendChild(el('p', 'Ohne Zeitraum: ' + z.baustellen.map(b => b.name).join(', '), 'notice kd-ohne'));
      }
    }
    if (!zeilen.length) liste.appendChild(el('p', 'Noch keine Kunden mit Baustellen.', 'notice'));
    box.appendChild(liste);

    const dub = dublettenAnzeige(kdDaten);
    if (dub.length) {
      const sek = el('section', null, 'kd-dubletten');
      sek.appendChild(el('h3', 'Mögliche Dubletten zur Prüfung'));
      sek.appendChild(el('p', 'Nur Vorschläge. Nichts wird automatisch zusammengeführt.', 'notice'));
      const ul = el('ul');
      for (const d of dub) ul.appendChild(el('li', d.namen.join(' / ') + ' – ' + d.grund));
      sek.appendChild(ul);
      box.appendChild(sek);
    }
  }

  function kdStamm(k) {
    const wrap = el('div', null, 'kd-stammwrap');
    const dl = el('dl', null, 'kd-stamm');
    let leer = true;
    for (const [label, wert] of [['Adresse', k.kundeAdresse], ['Ansprechpartner', k.kundeAnsprechpartner], ['Telefon', k.kundeTelefon], ['E-Mail', k.kundeEmail], ['Interne Bemerkung', k.kundeBemerkung]]) {
      if (!wert) continue;
      leer = false;
      dl.appendChild(el('dt', label));
      dl.appendChild(el('dd', wert));
    }
    if (leer) wrap.appendChild(el('p', 'Keine Kundenstammdaten hinterlegt.', 'notice'));
    else wrap.appendChild(dl);
    return wrap;
  }

  function kdDetail(b, p) {
    const aside = document.getElementById('kunden-details');
    if (!aside) return;
    aside.textContent = '';
    aside.appendChild(el('h3', b.name));
    const dl = el('dl');
    for (const [label, wert] of [['Auftragsnummer', b.auftragsnummer], ['Zeitraum', zeitraumText(b)], ['Status', b.beendet ? 'beendet' : 'aktiv'], ['Disposition', p ? p.dispoText : null]]) {
      dl.appendChild(el('dt', label));
      dl.appendChild(el('dd', wert || '–'));
    }
    aside.appendChild(dl);
    const bearbeiten = el('button', 'Bearbeiten', 'wp-btn kd-bearbeiten');
    bearbeiten.type = 'button';
    bearbeiten.onclick = () => kdFormular(b);
    aside.appendChild(bearbeiten);
    const dokSek = el('section', null, 'kd-abschnitt');
    dokSek.appendChild(el('h4', 'Dokumente'));
    const dokInhalt = el('div', 'Lade Dokumente …', 'notice');
    dokSek.appendChild(kdUploadFormular(b, () => { kdDokumenteLaden(b, dokInhalt); kdFotosLaden(b, fotoInhalt); }, false));
    dokSek.appendChild(dokInhalt);
    aside.appendChild(dokSek);
    kdDokumenteLaden(b, dokInhalt);
    const fotoSek = el('section', null, 'kd-abschnitt');
    fotoSek.appendChild(el('h4', 'Fotos'));
    fotoSek.appendChild(kdUploadFormular(b, () => { kdDokumenteLaden(b, dokInhalt); kdFotosLaden(b, fotoInhalt); }, true));
    const fotoInhalt = el('div', 'Lade Fotos …', 'notice');
    fotoSek.appendChild(fotoInhalt);
    aside.appendChild(fotoSek);
    kdFotosLaden(b, fotoInhalt);
    const rapSek = el('section', null, 'kd-abschnitt');
    rapSek.appendChild(el('h4', 'Arbeitsrapporte'));
    const rapInhalt = el('div', 'Lade Rapporte …', 'notice');
    rapSek.appendChild(rapInhalt);
    aside.appendChild(rapSek);
    kdRapporteLaden(b, rapInhalt);
    const nachSek = el('section', null, 'kd-abschnitt');
    nachSek.appendChild(el('h4', 'Nachrichten'));
    const nachInhalt = el('div', 'Lade Nachrichten …', 'notice');
    nachSek.appendChild(nachInhalt);
    aside.appendChild(nachSek);
    kdNachrichtenLaden(b, nachInhalt);
    const aufSek = el('section', null, 'kd-abschnitt');
    aufSek.appendChild(el('h4', 'Aufgaben'));
    const aufInhalt = el('div', 'Lade Aufgaben …', 'notice');
    aufSek.appendChild(aufInhalt);
    aside.appendChild(aufSek);
    kdAufgabenLaden(b, aufInhalt);
    const einSek = el('section', null, 'kd-abschnitt');
    einSek.appendChild(el('h4', 'Monteure und Fahrzeuge'));
    const einInhalt = el('div', 'Lade Einsätze …', 'notice');
    einSek.appendChild(einInhalt);
    aside.appendChild(einSek);
    kdEinsaetzeLaden(b, einInhalt);
  }

  // Büro-Upload über die bestehende Batch-Pipeline: create → file (je Datei) → confirm mit der gewählten Baustelle.
  // Bei Abbruch bleibt der offene Stapel im Speicher der Seite; erneutes Hochladen derselben Auswahl setzt ihn fort,
  // ohne doppelte Speicherung (die Pipeline erkennt bereits übertragene Dateien anhand der Prüfsumme).
  const UPLOAD_TYPEN = ['application/pdf', 'image/png', 'image/jpeg'];
  const UPLOAD_MAX_DATEI = 8 * 1024 * 1024;
  const UPLOAD_MAX_GESAMT = 16 * 1024 * 1024;
  const UPLOAD_MAX_ANZAHL = 40;
  const UPLOAD_FEHLER = {
    invalid_kategorie: 'Bitte eine Sichtbarkeit auswählen.',
    invalid_manifest: 'Die Dateiauswahl ist ungültig. Erlaubt sind PDF, JPEG und PNG bis 8 MB je Datei.',
    batch_too_large: 'Die Auswahl ist zu gross (höchstens 16 MB insgesamt, 40 Dateien).',
    upload_incomplete: 'Nicht alle Dateien sind übertragen. Bitte erneut hochladen.',
    wrong_site: 'Diese Baustelle kann für den Upload nicht gewählt werden.',
    project_unavailable: 'Für diese Baustelle ist kein Dokumentenordner eingerichtet.',
    content_conflict: 'Eine Datei hat sich geändert. Bitte die Auswahl neu treffen.',
    processing_busy: 'Der Upload wird bereits verarbeitet. Bitte kurz warten.',
    forbidden: 'Keine Berechtigung für den Dokumentupload.',
    verification_failed: 'Die Datei konnte nicht sicher gespeichert werden. Bitte erneut hochladen.',
    registration_failed: 'Das Dokument konnte nicht eingetragen werden. Der Stapel bleibt erhalten, bitte erneut bestätigen.',
  };
  let kdOffenerStapel = null;

  function kdUploadMeldung(code) {
    return UPLOAD_FEHLER[code] || 'Upload fehlgeschlagen. Bitte erneut versuchen.';
  }

  function kdAnfrageId() {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return 'req-' + Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
  }

  function kdUploadFormular(b, nachErfolg, nurFotos) {
    const wrap = el('form', null, 'kd-upload');
    wrap.appendChild(el('h4', nurFotos ? 'Fotos hochladen' : 'Dokumente hochladen'));
    const eingabe = document.createElement('input');
    eingabe.type = 'file';
    eingabe.multiple = true;
    eingabe.accept = nurFotos ? '.png,.jpg,.jpeg,image/png,image/jpeg' : '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg';
    eingabe.name = 'dateien';
    eingabe.setAttribute('aria-label', 'Dateien auswählen');
    wrap.appendChild(eingabe);
    const sicht = document.createElement('select');
    sicht.name = 'kategorie';
    sicht.setAttribute('aria-label', 'Sichtbarkeit');
    for (const [wert, text] of [['baustelle', 'Baustelle (Büro und zugeordnete Monteure)'], ['intern', 'Nur Büro'], ['persoenlich', 'Persönlich (nur Büro)']]) {
      const o = document.createElement('option');
      o.value = wert;
      o.textContent = text;
      sicht.appendChild(o);
    }
    wrap.appendChild(sicht);
    const status = el('p', null, 'notice kd-upload-status');
    status.setAttribute('role', 'status');
    wrap.appendChild(status);
    const knopf = el('button', 'Hochladen', 'wp-btn kd-upload-start');
    knopf.type = 'submit';
    wrap.appendChild(knopf);

    wrap.onsubmit = async ev => {
      ev.preventDefault();
      const dateien = Array.from(eingabe.files || []);
      if (!dateien.length) { status.className = 'wp-fehler'; status.textContent = 'Bitte mindestens eine Datei auswählen.'; return; }
      if (dateien.length > UPLOAD_MAX_ANZAHL) { status.className = 'wp-fehler'; status.textContent = kdUploadMeldung('batch_too_large'); return; }
      const zuGross = dateien.find(f => f.size > UPLOAD_MAX_DATEI);
      if (zuGross) { status.className = 'wp-fehler'; status.textContent = '„' + zuGross.name + '“ ist grösser als 8 MB.'; return; }
      if (dateien.some(f => !UPLOAD_TYPEN.includes(f.type) || (nurFotos && !f.type.startsWith('image/')))) { status.className = 'wp-fehler'; status.textContent = kdUploadMeldung('invalid_manifest'); return; }
      if (dateien.reduce((s, f) => s + f.size, 0) > UPLOAD_MAX_GESAMT) { status.className = 'wp-fehler'; status.textContent = kdUploadMeldung('batch_too_large'); return; }

      const signatur = JSON.stringify({ b: b.id, k: sicht.value, d: dateien.map(f => [f.name, f.size, f.type]) });
      knopf.disabled = true;
      status.className = 'notice kd-upload-status';
      let stapel = kdOffenerStapel && kdOffenerStapel.signatur === signatur ? kdOffenerStapel : null;
      let schritt = 'anlegen';
      try {
        if (!stapel) {
          const requestId = kdAnfrageId();
          const r = await bzCall('POST', '/app/admin/batches/create', { requestId, kategorie: sicht.value, files: dateien.map(f => ({ name: f.name, size: f.size, mime: f.type })) });
          stapel = { signatur, id: r.batch.id, uebertragen: new Set(), anzahl: dateien.length };
          kdOffenerStapel = stapel;
        }
        for (let i = 0; i < dateien.length; i++) {
          if (stapel.uebertragen.has(i)) continue;
          schritt = 'datei';
          status.textContent = 'Datei ' + (i + 1) + ' von ' + dateien.length + ' wird übertragen …';
          const fd = new FormData();
          fd.append('id', stapel.id);
          fd.append('index', String(i));
          fd.append('file', dateien[i], dateien[i].name);
          await bzCall('POST', '/app/admin/batches/file', fd);
          stapel.uebertragen.add(i);
        }
        schritt = 'bestaetigen';
        status.textContent = 'Dokument wird der Baustelle zugeordnet und gespeichert …';
        const fertig = await bzCall('POST', '/app/admin/batches/confirm', { id: stapel.id, siteId: String(b.id) });
        if (fertig.batch && fertig.batch.status !== 'FERTIG') throw { code: fertig.batch.error || 'processing_failed' };
        kdOffenerStapel = null;
        eingabe.value = '';
        status.className = 'notice kd-upload-ok';
        status.textContent = dateien.length + (dateien.length === 1 ? (nurFotos ? ' Foto' : ' Datei') : (nurFotos ? ' Fotos' : ' Dateien')) + ' hochgeladen und der Baustelle zugeordnet.';
        nachErfolg();
      } catch (e) {
        if (e && e.code === 'session_changed') return;
        const code = e && e.code;
        status.className = 'wp-fehler';
        const fortsetzbar = schritt !== 'anlegen' && stapel;
        status.textContent = kdUploadMeldung(code) + (fortsetzbar ? ' Erneut hochladen mit derselben Auswahl setzt den Vorgang fort.' : '');
        if (!stapel || schritt === 'anlegen') kdOffenerStapel = null;
      } finally {
        knopf.disabled = false;
      }
    };
    return wrap;
  }

  // Arbeitsrapporte der Baustelle (GET /app/admin/rapporte?siteId=). Zusammenfassung je Rapport, Details auf Klick.
  // Stunden: gespeicherter Wert, sonst aus Zeitangaben und Pause berechnet (wie bei der Eingabe).
  function rapStunden(r) {
    if (r.totalHours != null) return r.totalHours;
    const m = /^(\d{1,2}):(\d{2})$/;
    const a = m.exec(r.timeStart || ''), b = m.exec(r.timeEnd || '');
    if (!a || !b) return null;
    const min = (+b[1] * 60 + +b[2]) - (+a[1] * 60 + +a[2]) - (r.breakMinutes || 0);
    return min > 0 ? Math.round(min / 6) / 10 : null;
  }
  function rapDatum(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? m[3] + '.' + m[2] + '.' + m[1] : (iso || '–');
  }
  const RAP_FELDER = [['Zeit', r => r.timeStart && r.timeEnd ? r.timeStart + ' – ' + r.timeEnd : null], ['Pause', r => r.breakMinutes != null ? r.breakMinutes + ' min' : null], ['Stunden gesamt', r => rapStunden(r) != null ? String(rapStunden(r)) + ' h' : null], ['Material', r => r.materialUsed], ['Probleme', r => r.issues], ['Mehrarbeit', r => r.extraWork], ['Notizen', r => r.notes], ['Eingereicht', r => fotoDatum(r.submittedAt)]];
  async function kdRapporteLaden(b, inhalt) {
    const aktuell = () => kdAuswahl === b.id && inhalt.isConnected;
    try {
      const r = await bzCall('GET', '/app/admin/rapporte?siteId=' + encodeURIComponent(b.id));
      if (!aktuell()) return;
      const alle = (r.rapporte || []).slice().sort((x, y) => String(y.datum || '').localeCompare(String(x.datum || '')));
      inhalt.textContent = '';
      inhalt.className = '';
      if (r.unlesbar) inhalt.appendChild(el('p', r.unlesbar + (r.unlesbar === 1 ? ' Rapport kann nicht gelesen werden und wird ausgelassen.' : ' Rapporte können nicht gelesen werden und werden ausgelassen.'), 'notice'));
      if (!alle.length) { inhalt.appendChild(el('p', 'Keine Rapporte zu dieser Baustelle.', 'notice')); return; }
      const SEITENGROESSE = 20;
      const filter = { von: '', bis: '', autor: 'all', seite: 0 };
      const steuer = el('div', null, 'kd-rap-filter');
      const feld = (label, eingabe) => { const l = el('label', null, 'kd-rap-feld'); l.appendChild(el('span', label)); l.appendChild(eingabe); return l; };
      const vonEingabe = document.createElement('input'); vonEingabe.type = 'date';
      const bisEingabe = document.createElement('input'); bisEingabe.type = 'date';
      const autorAuswahl = document.createElement('select');
      const optionen = new Map();
      for (const rap of alle) if (rap.autorId != null && !optionen.has(String(rap.autorId))) optionen.set(String(rap.autorId), rap.autorName || 'Mitarbeiter ' + rap.autorId);
      autorAuswahl.appendChild(new Option('Alle Mitarbeiter', 'all'));
      for (const [id, name] of [...optionen.entries()].sort((x, y) => x[1].localeCompare(y[1], 'de'))) autorAuswahl.appendChild(new Option(name, id));
      steuer.append(feld('Von', vonEingabe), feld('Bis', bisEingabe), feld('Mitarbeiter', autorAuswahl));
      const zusammenfassung = el('p', null, 'kd-meta kd-rap-summe');
      const liste = el('ul', null, 'kd-rapporte');
      const seitenleiste = el('div', null, 'kd-rap-seiten');
      inhalt.append(steuer, zusammenfassung, liste, seitenleiste);
      const zurueck = el('button', 'Zurück', 'kd-rap-seite-knopf');
      zurueck.type = 'button';
      const weiter = el('button', 'Weiter', 'kd-rap-seite-knopf');
      weiter.type = 'button';
      const seitenText = el('span', null, 'kd-meta');
      seitenleiste.append(zurueck, seitenText, weiter);
      zurueck.onclick = () => { filter.seite = Math.max(0, filter.seite - 1); anzeigen(); };
      weiter.onclick = () => { filter.seite += 1; anzeigen(); };
      const aendern = () => { filter.seite = 0; anzeigen(); };
      vonEingabe.onchange = () => { filter.von = vonEingabe.value; aendern(); };
      bisEingabe.onchange = () => { filter.bis = bisEingabe.value; aendern(); };
      autorAuswahl.onchange = () => { filter.autor = autorAuswahl.value; aendern(); };

      function anzeigen() {
        // Filter über Rapportdatum (YYYY-MM-DD) und Mitarbeiter-ID. Fehlende Angaben werden nicht ergänzt.
        const gefiltert = alle.filter(x => (!filter.von || (x.datum || '') >= filter.von) && (!filter.bis || (x.datum || '') <= filter.bis) && (filter.autor === 'all' || String(x.autorId) === filter.autor));
        const stunden = gefiltert.map(rapStunden).filter(s => s != null);
        const summe = Math.round(stunden.reduce((s, x) => s + x, 0) * 10) / 10;
        const ohne = gefiltert.length - stunden.length;
        zusammenfassung.textContent = gefiltert.length + (gefiltert.length === 1 ? ' Rapport' : ' Rapporte') + ' · Summe ' + summe + ' h' + (ohne ? ' (' + ohne + ' ohne Stundenangabe nicht gezählt)' : '');
        const seiten = Math.max(1, Math.ceil(gefiltert.length / SEITENGROESSE));
        filter.seite = Math.min(filter.seite, seiten - 1);
        const start = filter.seite * SEITENGROESSE;
        liste.textContent = '';
        for (const rap of gefiltert.slice(start, start + SEITENGROESSE)) liste.appendChild(rapportEintrag(rap));
        seitenText.textContent = 'Seite ' + (filter.seite + 1) + ' von ' + seiten;
        zurueck.disabled = filter.seite === 0;
        weiter.disabled = filter.seite >= seiten - 1;
        if (!gefiltert.length) liste.appendChild(el('li', 'Keine Rapporte für diese Auswahl.', 'notice'));
      }

      function rapportEintrag(rap) {
        const li = el('li', null, 'kd-rapport');
        const kopf = el('button', null, 'kd-rapport-kopf');
        kopf.type = 'button';
        kopf.setAttribute('aria-expanded', 'false');
        kopf.appendChild(el('span', rapDatum(rap.datum), 'kd-dok-name'));
        const std = rapStunden(rap);
        kopf.appendChild(el('span', (rap.autorName || 'Name nicht hinterlegt') + (std != null ? ' · ' + std + ' h' : ''), 'kd-meta'));
        if (rap.workPerformed) kopf.appendChild(el('span', rap.workPerformed.length > 90 ? rap.workPerformed.slice(0, 90) + '…' : rap.workPerformed, 'kd-meta'));
        li.appendChild(kopf);
        const details = el('dl', null, 'kd-stamm kd-rapport-details');
        details.hidden = true;
        for (const [label, fn] of RAP_FELDER) {
          const wert = fn(rap);
          if (!wert) continue;
          details.appendChild(el('dt', label));
          details.appendChild(el('dd', wert));
        }
        if (rap.workPerformed) { details.appendChild(el('dt', 'Ausgeführte Arbeiten')); details.appendChild(el('dd', rap.workPerformed)); }
        li.appendChild(details);
        kopf.onclick = () => {
          const offen = details.hidden;
          details.hidden = !offen;
          kopf.setAttribute('aria-expanded', String(offen));
        };
        return li;
      }
      anzeigen();
    } catch (e) {
      if (!aktuell() || (e && e.code === 'session_changed')) return;
      inhalt.className = 'wp-fehler';
      inhalt.textContent = 'Rapporte konnten nicht geladen werden. Bitte erneut versuchen.';
    }
  }

  // Nachrichten zur Baustelle: Monteur-Anfragen aus GET /app/admin/requests (nach siteId gefiltert).
  // Antwort über den bestehenden Schreibweg POST /app/admin/requests/:id/reply. Keine neuen Speicher.
  const NACH_ART = { vehicle_service: 'Fahrzeug-Service', vehicle_repair: 'Fahrzeug-Reparatur', tool_repair: 'Werkzeug-Reparatur', material_request: 'Materialanfrage', site_issue: 'Baustellenproblem', general: 'Nachricht', document_upload: 'Dokument zur Prüfung', done_report: 'Fertigmeldung', delay_report: 'Verzögerungsmeldung', vacation_request: 'Ferienantrag' };
  const NACH_STATUS = [['neu', 'neu'], ['in_bearbeitung', 'in Bearbeitung'], ['terminiert', 'terminiert'], ['bereit', 'bereit'], ['erledigt', 'erledigt'], ['abgelehnt', 'abgelehnt']];
  const NACH_ANZAHL = 20;
  async function kdNachrichtenLaden(b, inhalt) {
    const aktuell = () => kdAuswahl === b.id && inhalt.isConnected;
    const laden = async () => {
      inhalt.textContent = 'Lade Nachrichten …';
      inhalt.className = 'notice';
      try {
        const r = await bzCall('GET', '/app/admin/requests');
        if (!aktuell()) return;
        const liste = (r.requests || []).filter(x => String(x.siteId) === String(b.id)).sort((x, y) => String(y.createdAt || '').localeCompare(String(x.createdAt || '')));
        inhalt.textContent = '';
        inhalt.className = '';
        if (!liste.length) { inhalt.appendChild(el('p', 'Keine Nachrichten zu dieser Baustelle.', 'notice')); return; }
        const zeige = liste.slice(0, NACH_ANZAHL);
        if (liste.length > NACH_ANZAHL) inhalt.appendChild(el('p', 'Die ' + NACH_ANZAHL + ' neuesten von ' + liste.length + ' Nachrichten werden angezeigt.', 'notice'));
        const ul = el('ul', null, 'kd-rapporte');
        for (const n of zeige) ul.appendChild(nachrichtEintrag(n));
        inhalt.appendChild(ul);
      } catch (e) {
        if (!aktuell() || (e && e.code === 'session_changed')) return;
        inhalt.className = 'wp-fehler';
        inhalt.textContent = 'Nachrichten konnten nicht geladen werden. Bitte erneut versuchen.';
      }
    };
    function nachrichtEintrag(n) {
      const li = el('li', null, 'kd-rapport');
      const kopf = el('button', null, 'kd-rapport-kopf');
      kopf.type = 'button';
      kopf.setAttribute('aria-expanded', 'false');
      kopf.appendChild(el('span', (NACH_ART[n.kind] || 'Nachricht') + ' · ' + (n.status || 'neu'), 'kd-dok-name'));
      kopf.appendChild(el('span', (n.message || '').length > 90 ? n.message.slice(0, 90) + '…' : (n.message || '–'), 'kd-meta'));
      li.appendChild(kopf);
      const details = el('div', null, 'kd-rapport-details');
      details.hidden = true;
      details.appendChild(el('p', n.message || '–'));
      const meta = [['Eingegangen', fotoDatum(n.createdAt)], ['Dringlichkeit', n.dringlichkeit], ['Antwort', n.reply], ['Termin', n.appointmentDate ? n.appointmentDate + (n.appointmentTime ? ' ' + n.appointmentTime : '') : null], ['Abholort', n.pickupLocation]];
      for (const [label, wert] of meta) if (wert) details.appendChild(el('p', label + ': ' + wert, 'kd-meta'));
      if (!['erledigt', 'abgelehnt'].includes(n.status)) details.appendChild(nachrichtAntwort(n));
      li.appendChild(details);
      kopf.onclick = () => { const offen = details.hidden; details.hidden = !offen; kopf.setAttribute('aria-expanded', String(offen)); };
      return li;
    }
    function nachrichtAntwort(n) {
      const form = el('form', null, 'kd-upload');
      const status = document.createElement('select');
      for (const [wert, text] of NACH_STATUS) status.appendChild(new Option(text, wert));
      status.value = n.status || 'neu';
      const datum = document.createElement('input'); datum.type = 'date';
      const text = document.createElement('textarea'); text.rows = 2; text.maxLength = 900; text.value = n.reply || '';
      const meldung = el('p', null, 'kd-upload-ok');
      const sende = el('button', 'Antwort speichern', 'kd-dok-laden');
      sende.type = 'submit';
      const feld = (label, eingabe) => { const l = el('label', null, 'kd-rap-feld'); l.appendChild(el('span', label)); l.appendChild(eingabe); return l; };
      form.append(feld('Status', status), feld('Termin (bei „terminiert“)', datum), feld('Antwort an den Monteur', text), sende, meldung);
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        if (status.value === 'terminiert' && !datum.value) { meldung.className = 'wp-fehler'; meldung.textContent = 'Für „terminiert“ bitte ein Datum angeben.'; return; }
        sende.disabled = true;
        meldung.className = 'kd-upload-ok'; meldung.textContent = 'Speichere …';
        try {
          const payload = { status: status.value, reply: text.value.trim() };
          if (datum.value) payload.appointmentDate = datum.value;
          await bzCall('POST', '/app/admin/requests/' + encodeURIComponent(n.id) + '/reply', payload);
          if (aktuell()) await laden();
        } catch (e) {
          if (e && e.code === 'session_changed') return;
          sende.disabled = false;
          meldung.className = 'wp-fehler';
          meldung.textContent = e && e.code === 'unchanged' ? 'Keine Änderung zum Speichern.' : 'Die Antwort konnte nicht gespeichert werden. Bitte erneut versuchen.';
        }
      };
      return form;
    }
    await laden();
  }

  // Aufgaben (To-dos) der Baustelle: nur Lesen. Quelle ist GET /app/admin/todos?siteId= (bestehender Aufgabenbestand).
  const AUF_STATUS = { open: 'offen', seen: 'gesehen', processing: 'in Bearbeitung', completed: 'erledigt', closed: 'geschlossen' };
  async function kdAufgabenLaden(b, inhalt) {
    const aktuell = () => kdAuswahl === b.id && inhalt.isConnected;
    try {
      const r = await bzCall('GET', '/app/admin/todos?siteId=' + encodeURIComponent(b.id));
      if (!aktuell()) return;
      const liste = (r.todos || []).slice().sort((x, y) => Number(y.erledigt === false) - Number(x.erledigt === false) || (y.priority || 0) - (x.priority || 0) || String(x.dueDate || '9999').localeCompare(String(y.dueDate || '9999')));
      inhalt.textContent = '';
      inhalt.className = '';
      if (!liste.length) { inhalt.appendChild(el('p', 'Keine Aufgaben zu dieser Baustelle.', 'notice')); return; }
      const ul = el('ul', null, 'kd-rapporte');
      for (const t of liste) {
        const li = el('li', null, 'kd-rapport');
        const kopf = el('button', null, 'kd-rapport-kopf');
        kopf.type = 'button';
        kopf.setAttribute('aria-expanded', 'false');
        const prio = t.priority === 1 ? 'P1 · ' : t.priority === 2 ? 'P2 · ' : '';
        kopf.appendChild(el('span', prio + (t.text || 'ohne Text'), 'kd-dok-name'));
        const faellig = t.dueDate ? 'fällig ' + rapDatum(t.dueDate) + (t.dueTime ? ' ' + t.dueTime : '') : 'ohne Fälligkeit';
        kopf.appendChild(el('span', (AUF_STATUS[t.status] || t.status || 'offen') + ' · ' + faellig + (t.zustaendig ? ' · ' + t.zustaendig : ''), 'kd-meta'));
        li.appendChild(kopf);
        const details = el('div', null, 'kd-rapport-details');
        details.hidden = true;
        if (t.notiz) details.appendChild(el('p', t.notiz));
        if (t.erstelltAm) details.appendChild(el('p', 'Angelegt: ' + (fotoDatum(t.erstelltAm) || '–') + (t.erstelltVon ? ' von ' + t.erstelltVon : ''), 'kd-meta'));
        if (t.quelle) details.appendChild(el('p', 'Quelle: ' + t.quelle, 'kd-meta'));
        li.appendChild(details);
        kopf.onclick = () => { const offen = details.hidden; details.hidden = !offen; kopf.setAttribute('aria-expanded', String(offen)); };
        ul.appendChild(li);
      }
      inhalt.appendChild(ul);
    } catch (e) {
      if (!aktuell() || (e && e.code === 'session_changed')) return;
      inhalt.className = 'wp-fehler';
      inhalt.textContent = 'Aufgaben konnten nicht geladen werden. Bitte erneut versuchen.';
    }
  }

  // Einsätze der Baustelle (Monteure und Fahrzeuge) aus dem bestehenden Planstand (GET /app/admin/planning).
  // Nur Anzeige: Zuordnung wird in der Wochenplanung geändert. Keine Angaben werden ergänzt.
  async function kdEinsaetzeLaden(b, inhalt) {
    const aktuell = () => kdAuswahl === b.id && inhalt.isConnected;
    try {
      const plan = await bzCall('GET', '/app/admin/planning?from=' + kdHeuteMinus(-7) + '&to=' + kdHeuteMinus(54));
      if (!aktuell()) return;
      const namen = new Map((plan.employees || []).map(e => [String(e.id), e.name || String(e.id)]));
      const eins = (plan.entries || []).filter(x => x.entry && String(x.entry.bsId) === String(b.id))
        .map(x => ({ key: x.key, entry: x.entry, datum: x.date, maId: x.entry.maId != null ? String(x.entry.maId) : null, start: x.entry.startzeit || null, ende: x.entry.endzeit || null, fzId: x.entry.fahrzeugId != null ? String(x.entry.fahrzeugId) : null, fzName: x.entry.fahrzeugName || null }))
        .sort((x, y) => String(x.datum).localeCompare(String(y.datum)));
      inhalt.textContent = '';
      inhalt.className = '';
      inhalt.appendChild(el('p', 'Zeitraum: 7 Tage zurück bis 7 Wochen voraus.', 'notice'));
      if (!eins.length) { inhalt.appendChild(el('p', 'Keine Einsätze in diesem Zeitraum.', 'notice')); return; }
      const monteure = new Map();
      const fahrzeuge = new Map();
      for (const e of eins) {
        if (e.maId) { const m = monteure.get(e.maId) || { tage: 0 }; m.tage += 1; m.name = namen.get(e.maId) || 'Mitarbeiter ' + e.maId; monteure.set(e.maId, m); }
        const fzKey = e.fzId || e.fzName;
        if (fzKey) { const f = fahrzeuge.get(fzKey) || { tage: 0 }; f.tage += 1; f.name = e.fzName || 'Fahrzeug ' + e.fzId; fahrzeuge.set(fzKey, f); }
      }
      const block = (titel, karten) => {
        const s = el('div', null, 'kd-einsatz-block');
        s.appendChild(el('h5', titel));
        if (!karten.size) { s.appendChild(el('p', 'Nicht zugeordnet.', 'kd-meta')); return s; }
        const ul = el('ul', null, 'kd-rapporte');
        for (const [, v] of karten) ul.appendChild(el('li', v.name + ' · ' + v.tage + (v.tage === 1 ? ' Einsatztag' : ' Einsatztage'), 'kd-meta'));
        s.appendChild(ul);
        return s;
      };
      inhalt.appendChild(block('Monteure', monteure));
      inhalt.appendChild(block('Fahrzeuge', fahrzeuge));
      const ul = el('ul', null, 'kd-rapporte');
      for (const e of eins.slice(0, 40)) ul.appendChild(einsatzZeile(e, plan, b, inhalt));
      inhalt.appendChild(el('h5', 'Einsätze'));
      inhalt.appendChild(ul);
      if (eins.length > 40) inhalt.appendChild(el('p', 'Die ersten 40 von ' + eins.length + ' Einsätzen werden angezeigt.', 'kd-meta'));
    } catch (e) {
      if (!aktuell() || (e && e.code === 'session_changed')) return;
      inhalt.className = 'wp-fehler';
      inhalt.textContent = 'Einsätze konnten nicht geladen werden. Bitte erneut versuchen.';
    }
  }

  // Einsatz bearbeiten: Fahrzeug setzen oder entfernen (action update) und Monteur umbuchen (action move, gleicher Tag).
  // Schreibweg ist der bestehende Planungs-Editor POST /app/admin/planning/edit mit Versionsprüfung über expectedEntry.
  function einsatzZeile(e, plan, b, inhalt) {
    const li = el('li', null, 'kd-einsatz');
    const zeit = e.start && e.ende ? e.start + ' – ' + e.ende : null;
    li.appendChild(el('span', rapDatum(e.datum) + ' · ' + (e.maId ? (plan.employees || []).find(m => String(m.id) === e.maId)?.name || 'Mitarbeiter ' + e.maId : 'Monteur nicht zugeordnet') + (zeit ? ' · ' + zeit : ''), 'kd-meta'));
    const form = el('form', null, 'kd-einsatz-form');
    const fz = document.createElement('select');
    fz.append(new Option('kein Fahrzeug', ''));
    for (const f of plan.fahrzeuge || []) fz.append(new Option(f.name, f.id));
    fz.value = e.fzId || '';
    const mo = document.createElement('select');
    for (const m of plan.employees || []) mo.append(new Option(m.name || m.id, m.id));
    mo.value = e.maId || '';
    const knopf = el('button', 'Speichern', 'wp-btn');
    knopf.type = 'submit';
    const meldung = el('span', null, 'kd-meta');
    form.append(feld('Fahrzeug', fz), feld('Monteur', mo), knopf, meldung);
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const aenderungen = [];
      const fzWert = fz.value || null;
      if (fzWert !== (e.fzId || null)) aenderungen.push({ action: 'update', fahrzeugId: fzWert });
      if (mo.value && mo.value !== (e.maId || '')) aenderungen.push({ action: 'move', targetEmployeeId: mo.value, targetDate: e.datum });
      if (!aenderungen.length) { meldung.textContent = 'Keine Änderung.'; return; }
      if (aenderungen.length > 1) { meldung.className = 'wp-fehler'; meldung.textContent = 'Fahrzeug und Monteur bitte in zwei Schritten speichern.'; return; }
      knopf.disabled = true;
      try {
        const rid = 'req-' + Array.from(crypto.getRandomValues(new Uint8Array(12)), x => x.toString(16).padStart(2, '0')).join('');
        await bzCall('POST', '/app/admin/planning/edit', { requestId: rid, confirmation: true, date: e.datum, key: e.key, expectedEntry: e.entry, ...aenderungen[0] });
        meldung.textContent = 'Gespeichert.';
        await kdEinsaetzeLaden(b, inhalt);
      } catch (err) {
        if (err && err.code === 'session_changed') return;
        knopf.disabled = false;
        meldung.className = 'wp-fehler';
        meldung.textContent = err && err.code === 'vehicle_occupied' ? 'Das Fahrzeug ist an diesem Tag bereits vergeben.' : err && err.code === 'destination_occupied' ? 'Der Monteur ist an diesem Tag bereits belegt.' : err && err.code === 'source_changed' ? 'Der Einsatz wurde inzwischen geändert. Bitte neu laden.' : 'Die Änderung konnte nicht gespeichert werden.';
      }
    };
    li.appendChild(form);
    return li;
  }

  // Fotos der Baustelle aus den Stapeln (GET /app/admin/batches/fotos). Vorschau lädt die Bilder über die API (mit Anmeldung).
  const fotoUrls = new Map();
  let fotoLupe = null;
  function fotoSchluessel(f) { return f.id + ':' + f.index; }
  function fotoDatum(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', dateStyle: 'short', timeStyle: 'short' }).format(d);
  }
  async function fotoBlob(b, f, modus) {
    const q = '?siteId=' + encodeURIComponent(b.id) + '&id=' + encodeURIComponent(f.id) + '&index=' + encodeURIComponent(f.index) + (modus ? '&modus=' + modus : '');
    return bzCall('GET', '/app/admin/batches/foto' + q, undefined, { binary: true });
  }
  function kdLupeSchliessen() {
    if (fotoLupe) { fotoLupe.remove(); fotoLupe = null; document.removeEventListener('keydown', kdLupeEsc); }
  }
  function kdLupeEsc(ev) { if (ev.key === 'Escape') kdLupeSchliessen(); }
  async function kdLupeOeffnen(b, f) {
    kdLupeSchliessen();
    const hülle = el('div', null, 'kd-lupe');
    hülle.setAttribute('role', 'dialog');
    hülle.setAttribute('aria-label', 'Foto ' + f.fileName);
    const karte = el('div', null, 'kd-lupe-karte');
    const kopf = el('div', null, 'kd-lupe-kopf');
    kopf.appendChild(el('strong', f.fileName));
    const schliessen = el('button', 'Schliessen', 'wp-btn'); schliessen.type = 'button'; schliessen.onclick = kdLupeSchliessen;
    kopf.appendChild(schliessen);
    karte.appendChild(kopf);
    const bild = el('p', 'Lade Bild …', 'notice');
    karte.appendChild(bild);
    const info = [fotoDatum(f.erfasstAm), f.erfasstVon, f.kategorie ? dokumentKategorieText(f.kategorie) : null, f.breite && f.hoehe ? f.breite + ' × ' + f.hoehe + ' px' : null].filter(Boolean).join(' · ');
    karte.appendChild(el('p', info, 'kd-meta'));
    const dl = el('button', 'Original herunterladen', 'wp-btn'); dl.type = 'button';
    dl.onclick = async () => {
      try {
        const blob = await fotoBlob(b, f, 'download');
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = f.fileName || 'foto';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (e) { if (e && e.code !== 'session_changed') dl.textContent = 'Fehlgeschlagen'; }
    };
    karte.appendChild(dl);
    hülle.appendChild(karte);
    hülle.onclick = ev => { if (ev.target === hülle) kdLupeSchliessen(); };
    document.body.appendChild(hülle);
    document.addEventListener('keydown', kdLupeEsc);
    fotoLupe = hülle;
    try {
      const url = await fotoUrl(b, f);
      if (fotoLupe !== hülle) return;
      const img = document.createElement('img');
      img.src = url; img.alt = f.fileName; img.className = 'kd-lupe-bild';
      bild.replaceWith(img);
    } catch (e) {
      if (fotoLupe === hülle && !(e && e.code === 'session_changed')) bild.textContent = 'Das Bild konnte nicht geladen werden.';
    }
  }
  async function fotoUrl(b, f) {
    const key = fotoSchluessel(f);
    if (!fotoUrls.has(key)) {
      const blob = await fotoBlob(b, f);
      fotoUrls.set(key, URL.createObjectURL(blob));
    }
    return fotoUrls.get(key);
  }
  async function kdFotosLaden(b, inhalt) {
    const aktuell = () => kdAuswahl === b.id && inhalt.isConnected;
    try {
      const r = await bzCall('GET', '/app/admin/batches/fotos?siteId=' + encodeURIComponent(b.id));
      if (!aktuell()) return;
      inhalt.textContent = '';
      inhalt.className = '';
      if (!r.fotos.length) { inhalt.className = 'notice'; inhalt.textContent = 'Keine Fotos hinterlegt.'; return; }
      const raster = el('div', null, 'kd-fotos');
      const beobachter = typeof IntersectionObserver === 'function' ? new IntersectionObserver((eintraege, obs) => {
        for (const e of eintraege) {
          if (!e.isIntersecting) continue;
          obs.unobserve(e.target);
          const img = e.target.querySelector('img');
          const f = e.target.__foto;
          fotoUrl(b, f).then(url => { img.src = url; }).catch(() => { e.target.classList.add('kd-foto-fehler'); });
        }
      }, { root: inhalt.closest('.kd-abschnitt') || null, rootMargin: '120px' }) : null;
      for (const f of r.fotos) {
        const kachel = el('button', null, 'kd-foto');
        kachel.type = 'button';
        kachel.__foto = f;
        const img = document.createElement('img');
        img.alt = f.fileName;
        img.loading = 'lazy';
        kachel.appendChild(img);
        kachel.appendChild(el('span', dokumentKategorieText(f.kategorie) + (fotoDatum(f.erfasstAm) ? ' · ' + fotoDatum(f.erfasstAm) : ''), 'kd-meta'));
        if (f.erfasstVon) kachel.appendChild(el('span', f.erfasstVon, 'kd-meta'));
        kachel.onclick = () => kdLupeOeffnen(b, f);
        raster.appendChild(kachel);
        if (beobachter) beobachter.observe(kachel); else fotoUrl(b, f).then(url => { img.src = url; }).catch(() => {});
      }
      inhalt.appendChild(raster);
    } catch (e) {
      if (!aktuell() || (e && e.code === 'session_changed')) return;
      inhalt.className = 'wp-fehler';
      inhalt.textContent = 'Fotos konnten nicht geladen werden. Bitte erneut versuchen.';
    }
  }

  // Dokumente der Baustelle (GET /app/admin/baustellen/:id/dokumente). Nur sichtbare Kategorien, Download über die API.
  async function kdDokumenteLaden(b, inhalt) {
    const aktuell = () => kdAuswahl === b.id && inhalt.isConnected;
    try {
      const r = await bzCall('GET', '/app/admin/baustellen/' + encodeURIComponent(b.id) + '/dokumente');
      if (!aktuell()) return;
      inhalt.textContent = '';
      if (!r.dokumente.length) { inhalt.className = 'notice'; inhalt.textContent = 'Keine Dokumente hinterlegt.'; return; }
      const liste = el('ul', null, 'kd-dokumente');
      for (const d of r.dokumente) {
        const li = el('li', null, 'kd-dokument');
        const info = el('span', null, 'kd-dok-info');
        info.appendChild(el('span', d.fileName || 'Dokument', 'kd-dok-name'));
        const meta = [dokumentKategorieText(d.kategorie), d.dokumentart, d.seiten ? d.seiten + ' S.' : null].filter(Boolean).join(' · ');
        info.appendChild(el('span', meta, 'kd-meta'));
        li.appendChild(info);
        const sicht = document.createElement('select');
        sicht.className = 'kd-dok-sicht';
        sicht.setAttribute('aria-label', 'Sichtbarkeit von ' + (d.fileName || 'Dokument'));
        for (const [wert, text] of [['baustelle', 'Baustelle'], ['intern', 'Nur Büro'], ['persoenlich', 'Persönlich']]) {
          const o = document.createElement('option');
          o.value = wert;
          o.textContent = text;
          sicht.appendChild(o);
        }
        sicht.value = KATEGORIE_TEXT[d.kategorie] ? d.kategorie : 'intern';
        const sichtMeldung = el('span', null, 'kd-meta kd-sicht-meldung');
        sichtMeldung.setAttribute('role', 'status');
        sicht.onchange = async () => {
          const neu = sicht.value;
          sicht.disabled = true;
          sichtMeldung.className = 'kd-meta kd-sicht-meldung';
          sichtMeldung.textContent = 'Wird gespeichert …';
          try {
            await bzCall('POST', '/app/admin/batches/kategorie', { siteId: String(b.id), dokumentId: d.id, kategorie: neu });
            d.kategorie = neu;
            sichtMeldung.textContent = 'Sichtbarkeit gespeichert.';
          } catch (e) {
            if (e && e.code === 'session_changed') return;
            sicht.value = d.kategorie;
            sichtMeldung.className = 'wp-fehler kd-sicht-meldung';
            sichtMeldung.textContent = e && e.code === 'forbidden' ? 'Nur das Büro darf die Sichtbarkeit ändern.' : 'Sichtbarkeit konnte nicht geändert werden. Bitte erneut versuchen.';
          } finally {
            sicht.disabled = false;
          }
        };
        info.appendChild(sicht);
        info.appendChild(sichtMeldung);
        const knopf = el('button', 'Herunterladen', 'wp-btn kd-dok-laden');
        knopf.type = 'button';
        knopf.onclick = async () => {
          knopf.disabled = true;
          try {
            const blob = await bzCall('GET', '/app/admin/baustellen/' + encodeURIComponent(b.id) + '/dokumente/' + encodeURIComponent(d.id) + '/datei', undefined, { binary: true });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = d.fileName || 'dokument';
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          } catch (e) {
            if (e && e.code !== 'session_changed') knopf.textContent = 'Fehlgeschlagen';
          } finally {
            knopf.disabled = false;
          }
        };
        li.appendChild(knopf);
        liste.appendChild(li);
      }
      inhalt.appendChild(liste);
    } catch (e) {
      if (!aktuell() || (e && e.code === 'session_changed')) return;
      inhalt.className = 'wp-fehler';
      inhalt.textContent = 'Dokumente konnten nicht geladen werden. Bitte erneut versuchen.';
    }
  }

  // Formular für Neuanlage (b = null) und Bearbeitung einer Baustelle samt Kundenstamm.
  function kdFormular(b) {
    const aside = document.getElementById('kunden-details');
    if (!aside) return;
    const neu = !b;
    const kunde = !neu && kdDaten ? (kdDaten.kunden || []).find(k => (k.baustellen || []).some(x => x.id === b.id)) : null;
    const original = neu ? {} : Object.assign({}, kunde || {}, b);
    aside.textContent = '';
    aside.appendChild(el('h3', neu ? 'Neuer Auftrag' : 'Baustelle bearbeiten'));
    const form = el('form', null, 'kd-formular');
    const meldung = el('p', null, 'wp-fehler');
    meldung.setAttribute('role', 'alert');
    const felder = [
      ['Kundenname', 'kunde', 'text', true, 'Kunde'],
      ['Kundennummer', 'kundennummer', 'text', false, 'Kunde'],
      ['Ansprechpartner', 'kundeAnsprechpartner', 'text', false, 'Kunde'],
      ['Telefon', 'kundeTelefon', 'tel', false, 'Kunde'],
      ['E-Mail', 'kundeEmail', 'email', false, 'Kunde'],
      ['Kundenadresse', 'kundeAdresse', 'text', false, 'Kunde'],
      ['Interne Bemerkung', 'kundeBemerkung', 'text', false, 'Kunde'],
      ['Baustellenname', 'name', 'text', true, 'Auftrag'],
      ['Auftragsnummer', 'auftragsnummer', 'text', false, 'Auftrag'],
      ['Baustellenadresse', 'adresse', 'text', false, 'Auftrag'],
      ['Von', 'von', 'date', true, 'Auftrag'],
      ['Bis', 'bis', 'date', true, 'Auftrag'],
      ['Monteure benötigt', 'requiredMonteurs', 'number', false, 'Auftrag'],
      ['Notiz', 'notiz', 'text', false, 'Auftrag'],
    ];
    let abschnitt = null;
    for (const [label, feld, typ, pflicht, gruppe] of felder) {
      if (gruppe !== abschnitt) { abschnitt = gruppe; form.appendChild(el('h4', gruppe === 'Kunde' ? 'Kunde' : 'Auftrag')); }
      const zeile = el('label', null, 'kd-feld');
      zeile.appendChild(el('span', label + (pflicht ? ' *' : '')));
      const inp = document.createElement('input');
      inp.type = typ;
      inp.name = feld;
      if (typ === 'number') { inp.min = '0'; inp.max = '50'; inp.step = '1'; }
      if (original[feld] !== undefined && original[feld] !== null) inp.value = String(original[feld]);
      if (pflicht) inp.required = true;
      zeile.appendChild(inp);
      form.appendChild(zeile);
    }
    const knopf = el('button', neu ? 'Auftrag anlegen' : 'Speichern', 'wp-btn kd-speichern');
    knopf.type = 'submit';
    form.appendChild(knopf);
    const abbrechen = el('button', 'Abbrechen', 'wp-btn');
    abbrechen.type = 'button';
    abbrechen.onclick = () => { aside.textContent = ''; if (b) kdDetail(b, kdPlan.get(b.id)); };
    form.appendChild(abbrechen);
    form.appendChild(meldung);
    // Nach einem Versionskonflikt: aktuellen Stand laden, eigene Eingaben behalten, Hinweis zeigen. Gespeichert wird erst beim erneuten Absenden.
    async function konfliktStandLaden(eigene) {
      try {
        const daten = await bzCall('GET', '/app/admin/kunden');
        let site = null, stamm = {};
        for (const k of (daten.kunden || [])) {
          const t = (k.baustellen || []).find(x => x.id === b.id);
          if (t) { site = t; stamm = k; break; }
        }
        if (!site) { meldung.textContent = 'Dieser Auftrag existiert nicht mehr. Bitte die Ansicht neu laden.'; return; }
        const aktuell = Object.assign({}, stamm, site);
        const felderNamen = felder.map(f => f[1]);
        const { werte: zusammen, hinweise } = konfliktZusammenfuehren(original, aktuell, eigene, felderNamen);
        for (const inp of form.querySelectorAll('input')) inp.value = zusammen[inp.name] ?? '';
        Object.assign(original, aktuell);
        const liste = hinweise.length ? hinweise.map(h => h.feld + ': aktuell „' + h.aktuell + '“' + (h.eigeneAenderung ? ', Ihre Eingabe „' + h.eigene + '“' : ' (von anderer Person geändert)')).join(' · ') : 'keine Abweichungen';
        meldung.textContent = 'Der Datensatz wurde inzwischen geändert (aktueller Stand, Version ' + (aktuell.version ?? 0) + ' übernommen). Ihre Eingaben bleiben stehen. Bitte prüfen und erneut speichern. ' + liste;
      } catch (e2) {
        meldung.textContent = kundenFehlerText(e2 && e2.code);
      }
    }
    form.onsubmit = async ev => {
      ev.preventDefault();
      const werte = {};
      for (const inp of form.querySelectorAll('input')) werte[inp.name] = inp.value;
      const body = kundenAenderung(werte, original, neu);
      const fehlt = kundenPflichtFehlt(werte, neu).filter(f => !String(werte[f] || '').trim());
      if (fehlt.length) { meldung.textContent = 'Bitte Pflichtfelder ausfüllen: ' + fehlt.join(', '); return; }
      if (!neu && !Object.keys(body).length) { meldung.textContent = 'Keine Änderung zum Speichern.'; return; }
      if (!neu) body.expectedVersion = Number(original.version ?? 0);
      knopf.disabled = true;
      try {
        if (neu) await bzCall('POST', '/app/admin/kunden/baustelle', body);
        else await bzCall('PATCH', '/app/admin/kunden/baustelle/' + encodeURIComponent(b.id), body);
        aside.textContent = '';
        await kdLaden();
      } catch (e) {
        knopf.disabled = false;
        if (!neu && e && e.code === 'version_konflikt') { await konfliktStandLaden(werte); return; }
        meldung.textContent = kundenFehlerText(e && e.code);
      }
    };
    aside.appendChild(form);
  }

  global.kundenFormular = kdFormular;
  global.kundenLaden = kdLaden;
  global.kundenRendern = kdRender;
})(typeof window !== 'undefined' ? window : globalThis);
