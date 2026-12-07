// Büro-Dispositionsoberfläche: Wochenkalender, Planungsvorschläge, Ablehnung mit Begründung und Übernahmevorschau.
// Nur Darstellung und Aufrufe bestehender Büro-Endpunkte (/app/admin/planning, /app/admin/planning/vorschlaege*).
// Schreibt nur nach ausdrücklicher Bestätigung in der Übernahmevorschau. Keine lokale Speicherung, keine Fremddaten.
(function (global) {
  'use strict';

  let panel = null, launcher = null, kalenderBox = null, listeBox = null, vorschauBox = null, meldung = null;
  let fromInput = null, toInput = null;
  let vorschlagStand = null;      // letzte Antwort von GET /vorschlaege (inkl. fingerprint)
  let vorschau = null;            // ausgewählte Vorschläge, noch nicht übernommen
  let epoch = 0;                  // ändert sich bei Abmeldung/Neuladen: veraltete Antworten werden verworfen

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };
  const knopf = (text, fn, cls = 'btn btn-sm') => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.onclick = fn;
    return b;
  };
  const zufallsId = () => {
    const b = new Uint8Array(12);
    global.crypto.getRandomValues(b);
    return 'req-' + Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  };
  const istoDatum = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const aktuelleSitzung = () => (typeof bzSession !== "undefined" ? bzSession : null);
  const angemeldet = () => Boolean(aktuelleSitzung());
  const fehlerText = e => {
    const c = e && (e.code || e.message);
    return ({
      vorschau_veraltet: 'Der Wochenplan hat sich geändert. Die Vorschau wurde verworfen. Bitte Vorschläge neu berechnen.',
      forbidden: 'Keine Berechtigung für diese Aktion.',
      zeitraum_ungueltig: 'Der Zeitraum ist ungültig.',
      grund_ungueltig: 'Bitte eine Begründung mit mindestens 3 Zeichen angeben.',
      nichts_zu_uebernehmen: 'Keiner der ausgewählten Vorschläge ist noch gültig.',
      network: 'Keine Verbindung zum Server. Nichts wurde gespeichert.'
    })[c] || 'Der Vorgang wurde nicht bestätigt. Bitte neu laden und prüfen. Nichts wurde gespeichert.';
  };
  function meldungSetzen(text, warnung) {
    if (!meldung) return;
    meldung.textContent = text;
    meldung.dataset.art = warnung ? 'warnung' : 'ok';
  }
  function zeitraum() {
    return { from: fromInput.value, to: toInput.value };
  }

  // ── Kalender: bestätigte Einteilungen je Tag ──────────────────────────────
  async function kalenderLaden() {
    const v = epoch;
    const { from, to } = zeitraum();
    kalenderBox.replaceChildren(el('p', 'muted', 'Lade Wochenplan …'));
    try {
      const d = await global.bzCall('GET', `/app/admin/planning?from=${from}&to=${to}`);
      if (v !== epoch) return;
      const mit = new Map((d.employees || []).map(e => [String(e.id), e.name]));
      const bs = new Map((d.sites || []).map(s => [String(s.id), s.name]));
      kalenderBox.replaceChildren();
      kalenderBox.append(el('h4', null, `Wochenplan ${from} bis ${to}`));
      const tage = new Map();
      for (const x of d.entries || []) {
        if (!tage.has(x.date)) tage.set(x.date, []);
        tage.get(x.date).push(x);
      }
      if (!tage.size) kalenderBox.append(el('p', 'muted', 'Keine bestätigten Einteilungen im Zeitraum.'));
      for (const [datum, eintraege] of [...tage.entries()].sort()) {
        const zeile = el('div', 'dispo-tag');
        zeile.append(el('strong', null, datum));
        for (const x of eintraege) {
          const e = x.entry || {};
          const zeit = e.startzeit && e.endzeit ? ` ${e.startzeit}–${e.endzeit}` : '';
          zeile.append(el('div', 'dispo-eintrag', `${mit.get(String(e.maId)) || 'Mitarbeiter ' + e.maId} → ${bs.get(String(e.bsId)) || 'Baustelle ' + e.bsId}${zeit}`));
        }
        kalenderBox.append(zeile);
      }
    } catch (e) {
      if (v !== epoch) return;
      kalenderBox.replaceChildren(el('p', 'warnung', 'Wochenplan konnte nicht geladen werden. ' + fehlerText(e)));
    }
  }

  // ── Vorschläge ──────────────────────────────────────────────────────────────
  async function vorschlaegeBerechnen() {
    const v = epoch;
    const { from, to } = zeitraum();
    vorschau = null;
    vorschauBox.replaceChildren();
    listeBox.replaceChildren(el('p', 'muted', 'Berechne Vorschläge …'));
    try {
      const s = await global.bzCall('GET', `/app/admin/planning/vorschlaege?from=${from}&to=${to}`);
      if (v !== epoch) return;
      vorschlagStand = s;
      listeAufbauen();
      meldungSetzen('');
    } catch (e) {
      if (v !== epoch) return;
      vorschlagStand = null;
      listeBox.replaceChildren(el('p', 'warnung', 'Vorschläge konnten nicht berechnet werden. ' + fehlerText(e)));
    }
  }

  function listeAufbauen() {
    const s = vorschlagStand;
    listeBox.replaceChildren();
    if (!s) return;
    const bsName = new Map((s.offen || []).map(o => [String(o.bsId), o.name || ('Baustelle ' + o.bsId)]));
    const z = s.zusammenfassung || {};
    listeBox.append(el('h4', null, `Offene Aufträge: ${z.offeneEinsaetze ?? (s.offen || []).length}`));
    listeBox.append(el('p', 'muted', `Vorgeschlagen: ${z.vorgeschlagen ?? s.vorschlaege.length} · Abgelehnt (ausgeblendet): ${(s.abgelehnt || []).length}`));

    if (!s.vorschlaege.length) listeBox.append(el('p', 'muted', 'Keine Vorschläge im Zeitraum.'));
    for (const v of s.vorschlaege) {
      const karte = el('article', 'vorschlag');
      karte.dataset.bsId = v.bsId; karte.dataset.maId = v.maId; karte.dataset.datum = v.datum;
      const kopf = el('label', 'vorschlag-kopf');
      const box = el('input'); box.type = 'checkbox'; box.dataset.auswahl = '1';
      kopf.append(box, el('span', null, ` Vorschlag – nicht bestätigt: ${v.name} → ${bsName.get(v.bsId) || 'Baustelle ' + v.bsId} am ${v.datum}`));
      karte.append(kopf);
      const zeit = v.zeit && v.zeit.von && v.zeit.bis ? `${v.zeit.von}–${v.zeit.bis}` : 'Zeit fehlt';
      karte.append(el('div', 'muted', `${zeit} · ${v.begruendung || ''}`));
      if (v.hinweis) karte.append(el('div', 'warnung', v.hinweis));
      if (v.neubewertung) karte.append(el('div', 'muted', 'Neu bewertet: ' + v.neubewertung.grund));

      const ab = el('div', 'dispo-ablehnen');
      const grund = el('input'); grund.type = 'text'; grund.placeholder = 'Begründung für Ablehnung (Pflicht)';
      grund.maxLength = 500;
      const abBtn = knopf('Vorschlag ablehnen', () => vorschlagAblehnen(v, grund.value));
      ab.append(grund, abBtn);
      karte.append(ab);
      listeBox.append(karte);
    }

    if ((s.abgelehnt || []).length) {
      const liste = el('details'); liste.append(el('summary', null, 'Abgelehnte Vorschläge (ausgeblendet)'));
      for (const a of s.abgelehnt) liste.append(el('div', 'muted', `${a.name || 'Monteur ' + a.maId} am ${a.datum}: ${a.grund || ''}`));
      listeBox.append(liste);
    }
    for (const h of s.hinweise || []) listeBox.append(el('div', 'warnung', `${bsName.get(String(h.bsId)) || 'Baustelle ' + h.bsId} am ${h.datum}: ${h.grund}`));
    for (const p of s.datenprobleme || []) listeBox.append(el('div', 'warnung', `Datenproblem: ${p.name} – ${p.text}`));

    if (s.vorschlaege.length) listeBox.append(knopf('Ausgewählte Vorschläge übernehmen …', vorschauZeigen, 'btn'));
  }

  async function vorschlagAblehnen(v, grundRoh) {
    const grund = String(grundRoh || '').trim();
    if (grund.length < 3) { meldungSetzen('Bitte eine Begründung mit mindestens 3 Zeichen angeben. Nichts wurde abgelehnt.', true); return; }
    const { from, to } = zeitraum();
    const ep = epoch;
    try {
      await global.bzCall('POST', '/app/admin/planning/vorschlaege/ablehnen', { requestId: zufallsId(), from, to, bsId: v.bsId, maId: v.maId, datum: v.datum, grund });
      if (ep !== epoch) return;
      meldungSetzen('Vorschlag abgelehnt.');
      await vorschlaegeBerechnen();
    } catch (e) {
      if (ep !== epoch) return;
      meldungSetzen(fehlerText(e), true);
    }
  }

  // ── Übernahmevorschau: nichts wird vor der ausdrücklichen Bestätigung gespeichert ─────
  function vorschauZeigen() {
    const karten = [...listeBox.querySelectorAll('article.vorschlag')].filter(k => k.querySelector('input[data-auswahl]').checked);
    vorschauBox.replaceChildren();
    if (!karten.length) { meldungSetzen('Bitte mindestens einen Vorschlag auswählen.', true); return; }
    vorschau = karten.map(k => ({ bsId: k.dataset.bsId, maId: k.dataset.maId, datum: k.dataset.datum }));
    vorschauBox.append(el('h4', null, 'Übernahmevorschau (noch nicht gespeichert)'));
    for (const a of vorschau) vorschauBox.append(el('div', 'dispo-eintrag', `${a.datum}: Monteur ${a.maId} → Baustelle ${a.bsId}`));
    vorschauBox.append(el('p', 'muted', 'Beim Übernehmen prüft der Server den Wochenplan erneut. Hat er sich geändert, wird nichts gespeichert.'));
    vorschauBox.append(knopf('Verbindlich übernehmen', uebernehmen, 'btn btn-primary'));
    vorschauBox.append(knopf('Abbrechen', () => { vorschau = null; vorschauBox.replaceChildren(); }, 'btn btn-sm'));
  }

  async function uebernehmen() {
    if (!vorschau || !vorschlagStand) return;
    const { from, to } = zeitraum();
    const ep = epoch;
    const auswahl = vorschau;
    try {
      const r = await global.bzCall('POST', '/app/admin/planning/vorschlaege/uebernahme', {
        requestId: zufallsId(), from, to, fingerprint: vorschlagStand.fingerprint, auswahl
      });
      if (ep !== epoch) return;
      const ok = (r.results || []).filter(x => x.status === 'applied').length;
      const abgewiesen = (r.results || []).length - ok;
      vorschau = null; vorschauBox.replaceChildren();
      meldungSetzen(`Übernommen: ${ok}` + (abgewiesen ? ` · Nicht übernommen: ${abgewiesen} (Plan hat sich an dieser Stelle geändert)` : ''), abgewiesen > 0);
      await kalenderLaden();
      await vorschlaegeBerechnen();
    } catch (e) {
      if (ep !== epoch) return;
      vorschau = null; vorschauBox.replaceChildren();
      meldungSetzen(fehlerText(e), true);
      if (e && e.code === 'vorschau_veraltet') listeBox.replaceChildren(el('p', 'warnung', fehlerText(e)));
    }
  }

  // ── Panel ───────────────────────────────────────────────────────────────────
  function panelAufbauen() {
    panel = el('section', 'card');
    panel.id = 'office-planning-panel';
    panel.hidden = true;
    const kopf = el('div', 'dispo-kopf');
    kopf.append(el('h3', null, 'Wochenplanung (Büro)'));
    fromInput = el('input'); fromInput.type = 'date'; fromInput.value = istoDatum(new Date());
    toInput = el('input'); toInput.type = 'date';
    const bis = new Date(); bis.setDate(bis.getDate() + 6); toInput.value = istoDatum(bis);
    const zeitBox = el('div', 'dispo-zeitraum');
    zeitBox.append(el('label', null, 'Von '), fromInput, el('label', null, ' bis '), toInput);
    zeitBox.append(knopf('Wochenplan laden', kalenderLaden));
    zeitBox.append(knopf('Vorschläge berechnen', vorschlaegeBerechnen, 'btn btn-primary'));
    meldung = el('div', 'dispo-meldung');
    kalenderBox = el('div', 'dispo-kalender'); kalenderBox.id = 'office-dispo-kalender';
    listeBox = el('div', 'dispo-liste'); listeBox.id = 'office-dispo-liste';
    vorschauBox = el('div', 'dispo-vorschau');
    const schliessen = knopf('Schließen', () => panelSchliessen());
    panel.append(kopf, zeitBox, meldung, kalenderBox, listeBox, vorschauBox, schliessen);
    (document.querySelector('main') || document.body).append(panel);
  }

  function panelSchliessen() {
    epoch++;
    vorschlagStand = null; vorschau = null;
    if (panel) panel.hidden = true;
  }

  function oeffnen() {
    if (!angemeldet()) { meldungSetzen('Bitte zuerst im Büro anmelden.', true); return; }
    if (!panel) panelAufbauen();
    panel.hidden = false;
    kalenderLaden();
  }

  // Sichtbarkeit: nur bei angemeldeter Büro-Sitzung und freigeschalteter Planung.
  // Die Prüfung läuft je Anmeldung einmal; bei Abmeldung wird alles zurückgesetzt (keine Daten einer anderen Sitzung).
  let geprueftFuer = null;
  async function pruefeFeature() {
    const sitzung = aktuelleSitzung();
    if (!sitzung) { launcher.hidden = true; return; }
    if (geprueftFuer === sitzung) return;
    geprueftFuer = sitzung;
    const v = epoch;
    try {
      const f = await global.bzCall('GET', '/app/admin/features');
      if (v === epoch && launcher) launcher.hidden = f.planningEnabled !== true;
    } catch (e) {
      if (launcher) launcher.hidden = true;
    }
  }
  function beobachte() {
    if (!launcher) return;
    if (!aktuelleSitzung()) {
      if (geprueftFuer !== null) {
        geprueftFuer = null;
        epoch++;
        vorschlagStand = null; vorschau = null;
        if (panel) { panel.hidden = true; panel.replaceChildren(); panel = null; }
      }
      launcher.hidden = true;
      return;
    }
    pruefeFeature();
  }

  function mount() {
    if (launcher) return;
    launcher = knopf('📅 Wochenplanung', oeffnen, 'nav-btn');
    launcher.id = 'office-planning-launch';
    launcher.hidden = true;
    (document.querySelector('header nav') || document.body).append(launcher);
    setInterval(beobachte, 700);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})(window);
