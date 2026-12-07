// P7 Excel-Abgleich, reiner Teil (ohne DOM, ohne Netzwerk). Liest eine Wochenplan-Datei lokal, erkennt das Raster
// (Monteure untereinander, Datumsköpfe nebeneinander) und prüft die Zeilen. Keine Makroausführung, keine externen
// Verknüpfungen: nur XLSX.read mit Datentyp „array“ und sheet_to_json. Die Bibliothek ist lokal eingebunden (vendor/xlsx).
(function (global) {
  'use strict';

  const MAX_BYTES = 2 * 1024 * 1024;          // 2 MB Dateigröße
  const MAX_ZEILEN = 2000;                     // wie der Serverfilter (excel-wochenplan.js)
  const MAX_TAGE = 62;                         // Zeitraum wie der Serverfilter (zeitraumGueltig)
  const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
  const DE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;

  // Datum aus Zelltext (ISO oder dd.mm.yyyy) als ISO-Text, sonst null.
  function istDatum(text) {
    const s = String(text ?? '').trim();
    let m = ISO.exec(s);
    if (m) return gueltig(+m[1], +m[2], +m[3]) ? s : null;
    m = DE.exec(s);
    if (m) {
      const iso = `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
      return gueltig(+m[3], +m[2], +m[1]) ? iso : null;
    }
    return null;
  }
  // Kopfzeile ohne Jahr (z. B. „Montag 07.12.“, so im Wochenplan üblich): Jahr aus dem Blattnamen, sonst das Jahr,
  // in dem das Datum dem heutigen am nächsten liegt. Die Annahme wird zurückgemeldet (jahrAngenommen), nie still.
  const KOPF_OHNE_JAHR = /(^|[^0-9])(\d{1,2})\.(\d{1,2})\.?(?![0-9.])/;
  function kopfDatum(text, blattName, heute) {
    const voll = istDatum(text);
    if (voll) return { datum: voll, angenommen: false };
    const m = KOPF_OHNE_JAHR.exec(String(text ?? '').trim());
    if (!m) return null;
    const tag = +m[2], monat = +m[3];
    if (!gueltig(2000, monat, tag) && !gueltig(2024, monat, tag)) return null;
    const jm = /(^|[^0-9])(20[0-9]{2})([^0-9]|$)/.exec(String(blattName || ''));
    let jahr = jm ? +jm[2] : null;
    if (jahr && !gueltig(jahr, monat, tag)) return null;
    if (!jahr) {
      const bezug = heute instanceof Date ? heute : new Date();
      const y = bezug.getFullYear();
      let best = null;
      for (const j of [y - 1, y, y + 1]) {
        if (!gueltig(j, monat, tag)) continue;
        const diff = Math.abs(Date.UTC(j, monat - 1, tag) - Date.UTC(bezug.getFullYear(), bezug.getMonth(), bezug.getDate()));
        if (!best || diff < best.diff) best = { j, diff };
      }
      if (!best) return null;
      jahr = best.j;
    }
    const iso = jahr + '-' + String(monat).padStart(2, '0') + '-' + String(tag).padStart(2, '0');
    return { datum: iso, angenommen: !jm };
  }
  function gueltig(j, m, t) {
    const d = new Date(Date.UTC(j, m - 1, t));
    return d.getUTCFullYear() === j && d.getUTCMonth() === m - 1 && d.getUTCDate() === t;
  }

  // Raster aus Tabellenzeilen (Array von Arrays) lesen. Liefert Zeilen je Monteur und Tag.
  // Kopfzeile: enthält mindestens zwei Datumswerte. Erste Zelle links: Monteurname (Spalte A oder erste nicht leere).
  function wochenplanAusTabelle(rows, blattName, heute) {
    if (!Array.isArray(rows)) return { ok: false, fehler: 'kein_wochenplan' };
    let kopf = -1, spalten = [], jahrAngenommen = false;
    for (let i = 0; i < Math.min(rows.length, 30); i++) {
      const r = rows[i] || [];
      const dt = [];
      r.forEach((c, j) => { const k = kopfDatum(c, blattName, heute); if (k) { dt.push([j, k.datum]); if (k.angenommen) jahrAngenommen = true; } });
      if (dt.length >= 1) { kopf = i; spalten = dt; break; }
    }
    if (kopf < 0) return { ok: false, fehler: 'kein_wochenplan' };
    const nameSpalte = Math.min(...spalten.map(([j]) => j)) > 0 ? 0 : -1;
    const zeilen = [], hinweise = [];
    for (let i = kopf + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const name = String(nameSpalte >= 0 ? (r[nameSpalte] ?? '') : (r.find(c => String(c ?? '').trim()) ?? '')).trim();
      if (!name) continue;
      for (const [j, datum] of spalten) {
        const text = String(r[j] ?? '').replace(/\s+/g, ' ').trim();
        if (text) zeilen.push({ datum, monteurName: name, text });
      }
    }
    if (zeilen.length > MAX_ZEILEN) return { ok: false, fehler: 'zu_viele_zeilen', anzahl: zeilen.length };
    return { ok: true, zeilen, tage: spalten.map(([, d]) => d), hinweise, jahrAngenommen };
  }

  // Zeilen prüfen: Datum im Zeitraum, Name und Text vorhanden, keine doppelten Zeilen in derselben Datei.
  // Liefert gültige Zeilen und Fehlerliste mit Zeilenindex (nichts wird verworfen, ohne es zu melden).
  function validiereZeilen(zeilen) {
    const fehler = [], gueltige = [];
    const gesehen = new Set();
    zeilen.forEach((z, i) => {
      if (!istDatum(z?.datum)) { fehler.push({ zeile: i, grund: 'datum_ungueltig' }); return; }
      if (!String(z.monteurName ?? '').trim()) { fehler.push({ zeile: i, grund: 'monteur_fehlt' }); return; }
      if (!String(z.text ?? '').trim()) { fehler.push({ zeile: i, grund: 'text_fehlt' }); return; }
      const schluessel = `${z.datum}|${z.monteurName}|${z.text}`;
      if (gesehen.has(schluessel)) { fehler.push({ zeile: i, grund: 'doppelt_in_datei' }); return; }
      gesehen.add(schluessel);
      gueltige.push(z);
    });
    const tage = [...new Set(gueltige.map(z => z.datum))].sort();
    return { zeilen: gueltige, fehler, von: tage[0] || null, bis: tage[tage.length - 1] || null };
  }

  // Zeitraum für die Abfrage: von erstem bis letztem Tag, höchstens MAX_TAGE Tage (sonst Fehler).
  function zeitraumFuer(von, bis) {
    if (!von || !bis) return { ok: false, fehler: 'kein_zeitraum' };
    const tage = (Date.parse(bis) - Date.parse(von)) / 86400000 + 1;
    if (!(tage >= 1 && tage <= MAX_TAGE)) return { ok: false, fehler: 'zeitraum_ungueltig' };
    return { ok: true, von, bis };
  }

  // XLSX lesen: Erste Tabelle, Rohwerte. Prüft Größe und Zip-Signatur. XLSX-Bibliothek muss lokal geladen sein.
  // Sperre wie im Wochenplan-Import (index.html, wpTestDateiPruefung): TEST im Dateinamen oder ein _Sync-Blatt
  // mit testfile=true bzw. ungültigem Marker. Ein produktiver Import wird dann nicht vorbereitet.
  const TEST_MELDUNG = 'TEST-Wochenplan erkannt. Import in den produktiven Wochenplan ist gesperrt.';
  const SYNC_UNKLAR_MELDUNG = 'Wochenplan mit unklarem Sync-Status erkannt. Produktiver Import wurde aus Sicherheitsgründen gesperrt.';
  function istTestDateiname(name) {
    return /(^|[^a-zäöüß])test(?![a-zäöüß])/i.test(String(name || ''));
  }
  function syncStatus(wb) {
    const blatt = ((wb && wb.SheetNames) || []).find(n => String(n).trim().toLowerCase() === '_sync');
    if (!blatt) return 'kein-sync';
    const ws = wb.Sheets && wb.Sheets[blatt];
    const a1 = ws && ws.A1, b1 = ws && ws.B1;
    if (!a1 || String(a1.v ?? '').trim().toLowerCase() !== 'testfile' || !b1) return 'sync-unklar';
    const wert = typeof b1.v === 'boolean' ? b1.v : String(b1.v ?? '').trim().toLowerCase();
    if (wert === true || wert === 'true') return 'testfile=true';
    if (wert === false || wert === 'false') return 'testfile=false';
    return 'sync-unklar';
  }
  // Liefert eine Sperrmeldung oder '' (kein Sperrgrund).
  function importSperre(dateiname, sync) {
    if (istTestDateiname(dateiname)) return TEST_MELDUNG;
    if (sync === 'testfile=true') return TEST_MELDUNG;
    if (sync === 'sync-unklar') return SYNC_UNKLAR_MELDUNG;
    return '';
  }
  function xlsxZeilenLesen(bytes, xlsx) {
    if (!bytes || !bytes.byteLength) return { ok: false, fehler: 'datei_leer' };
    if (bytes.byteLength > MAX_BYTES) return { ok: false, fehler: 'datei_zu_gross' };
    const u = new Uint8Array(bytes);
    if (!(u[0] === 0x50 && u[1] === 0x4b)) return { ok: false, fehler: 'kein_xlsx' };      // PK-Zip-Signatur
    if (!xlsx || typeof xlsx.read !== 'function') return { ok: false, fehler: 'bibliothek_fehlt' };
    const wb = xlsx.read(u, { type: 'array', cellFormula: false, cellHTML: false, cellStyles: false, bookVBA: false });
    const name = (wb.SheetNames || [])[0];
    if (!name) return { ok: false, fehler: 'kein_blatt' };
    const rows = xlsx.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: false, blankrows: false });
    return { ok: true, blatt: name, rows, sync: syncStatus(wb) };
  }

  // Antwort von POST /app/admin/planning/excel-abgleich in Prüfgruppen teilen. Reine Anzeige: nichts wird verändert.
  //  neu            : im LagerTool fehlend und eindeutig übernehmbar (planChanges)
  //  geaendert      : Abweichung zum LagerTool (anderer Monteur, andere Zeit, Kollision, Doppelung) – nie automatisch
  //  unveraendert   : bereits gleich im LagerTool
  //  nichtZuordenbar: Zeilen ohne eindeutigen Monteur oder Baustelle (Serverliste „unklar“)
  //  nichtUebernommen: eindeutig, aber vom Übernahmeweg nicht vorgesehen (Grund angegeben)
  //  nurImLagertool : Einteilung im LagerTool ohne Excel-Zeile – bleibt unangetastet
  //  kapazitaet     : Excel-Bedarf größer als eingeplante Monteure
  const GEAENDERT = new Set(['andere_einsatzzeit', 'anderer_monteur', 'planungskollision', 'doppelte_baustelle', 'mehrdeutige_baustelle']);
  function abgleichGruppen(antwort) {
    const zeilen = Array.isArray(antwort?.zeilen) ? antwort.zeilen : [];
    const g = { neu: [], geaendert: [], unveraendert: [], nichtZuordenbar: [], nichtUebernommen: antwort?.nichtUebernommen || [], nurImLagertool: [], kapazitaet: [] };
    const abgelehnt = new Set(g.nichtUebernommen.map(x => `${x.datum}|${x.maId}|${x.bsId}`));
    for (const z of zeilen) {
      if (z.status === 'nur_in_excel' && abgelehnt.has(`${z.datum}|${z.monteurId}|${z.bsId}`)) continue;   // steht in nichtUebernommen
      if (z.status === 'nur_in_excel') g.neu.push(z);
      else if (GEAENDERT.has(z.status)) g.geaendert.push(z);
      else if (z.status === 'uebereinstimmung') g.unveraendert.push(z);
      else if (z.status === 'nur_im_lagertool') g.nurImLagertool.push(z);
      else if (z.status === 'fehlende_kapazitaet') g.kapazitaet.push(z);
    }
    g.nichtZuordenbar = Array.isArray(antwort?.unklar) ? antwort.unklar : [];
    return g;
  }

  const api = { MAX_BYTES, MAX_ZEILEN, MAX_TAGE, istDatum, wochenplanAusTabelle, validiereZeilen, zeitraumFuer, xlsxZeilenLesen, abgleichGruppen, importSperre, istTestDateiname };
  global.OfficeExcelCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
