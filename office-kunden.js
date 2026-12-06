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

  const api = { ansichtZeilen, zeitraumText, dublettenAnzeige };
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
    aside.appendChild(el('p', 'Dokumente, Fotos, Rapporte, Nachrichten und Aufgaben werden in den Baustellendetails angezeigt, sobald diese Ansicht angebunden ist (offener Punkt in der P4-Dokumentation).', 'notice'));
  }

  global.kundenLaden = kdLaden;
  global.kundenRendern = kdRender;
})(typeof window !== 'undefined' ? window : globalThis);
