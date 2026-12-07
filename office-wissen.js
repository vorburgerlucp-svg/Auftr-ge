// P8 Betriebswissen (Büro-Oberfläche). Pflege der Wissensbasis über die vorhandenen Endpunkte:
//   GET  /app/admin/wissen                              Liste (Büro-Sicht mit Entwurf, Verlauf)
//   POST /app/admin/wissen                              Entwurf anlegen
//   POST /app/admin/wissen/<id>/aendern                 Entwurf ändern (erwartete Version)
//   POST /app/admin/wissen/<id>/veroeffentlichen        Fassung verbindlich machen (erwartete Version)
//   POST /app/admin/wissen/<id>/archivieren             archivieren (erwartete Version)
// Jede Änderung nennt die Version, die das Büro gesehen hat. Bei Konflikt (409) wird nichts überschrieben;
// das Büro lädt neu. Alle Texte werden als reiner Text angezeigt (kein HTML aus der Datenbank).
(function (global) {
  'use strict';
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n; };
  const btn = (text, fn, cls = 'wp-btn') => { const b = el('button', text, cls); b.type = 'button'; b.onclick = fn; return b; };
  const bzRuf = (...a) => (typeof bzCall === 'function' ? bzCall(...a) : Promise.reject({ code: 'nicht_verbunden' }));

  const FEHLER = {
    version_conflict: 'Der Eintrag wurde inzwischen von jemand anderem geändert. Nichts wurde gespeichert. Bitte neu laden.',
    unchanged: 'Keine Änderung zum Speichern.',
    invalid_kategorie: 'Bitte eine Kategorie wählen.',
    invalid_titel: 'Der Titel braucht mindestens 3 Zeichen (höchstens 120).',
    invalid_text: 'Der Text braucht mindestens 3 Zeichen (höchstens 4000).',
    already_published: 'Diese Fassung ist bereits veröffentlicht.',
    already_archived: 'Dieser Eintrag ist bereits archiviert.',
    forbidden: 'Keine Berechtigung für die Betriebswissen-Pflege.',
    not_found: 'Eintrag nicht gefunden.',
  };
  const fehlerText = e => FEHLER[e?.code || e?.error] || 'Fehler: ' + (e?.code || e?.error || 'unbekannt');

  // Reine Hilfsfunktionen (ohne DOM), für Tests.
  const SPRACHEN_UEBERSETZUNG = ['fr', 'pl', 'en', 'sr', 'it'];
  const SPRACHEN_NAME = { fr: 'Französisch', pl: 'Polnisch', en: 'Englisch', sr: 'Serbisch', it: 'Italienisch' };
  // Zeile je Sprache: übersetzt (für diese Version), sonst "fehlt – deutsche Fassung".
  function uebersetzungsZeile(e) {
    const i18n = e.live?.i18n || {};
    return 'Übersetzungen: ' + SPRACHEN_UEBERSETZUNG.map(k => {
      const u = i18n[k];
      if (u && u.version === e.live?.version && u.status === 'uebersetzt') return SPRACHEN_NAME[k] + ' ✓';
      if (u && u.status === 'nicht_verfuegbar') return SPRACHEN_NAME[k] + ' (kein Übersetzungsdienst)';
      return SPRACHEN_NAME[k] + ' fehlt';
    }).join(' · ');
  }
  async function uebersetzen(id, sprache) {
    if (laeuft) return;
    laeuft = true;
    try {
      const d = await bzRuf('POST', `/app/admin/wissen/${encodeURIComponent(id)}/uebersetzen`, { sprache });
      setHinweis(d.status === 'uebersetzt' ? `Übersetzung (${SPRACHEN_NAME[sprache]}) gespeichert.` : `Keine Übersetzung gespeichert (${d.status}). Die deutsche Fassung bleibt verbindlich.`, d.status === 'uebersetzt' ? 'ok' : 'fehler');
      await laden();
    } catch (e) { setHinweis(fehlerText(e), 'fehler'); }
    finally { laeuft = false; }
  }

  function statusText(e) {
    if (e.status === 'veroeffentlicht') return `Veröffentlicht (Version ${e.live?.version ?? e.version})`;
    if (e.status === 'archiviert') return 'Archiviert';
    return `Entwurf (Version ${e.version})`;
  }
  function gruppieren(eintraege, kategorien) {
    const gruppen = new Map();
    for (const k of Object.keys(kategorien || {})) gruppen.set(k, []);
    for (const e of eintraege || []) {
      if (!gruppen.has(e.kategorie)) gruppen.set(e.kategorie, []);
      gruppen.get(e.kategorie).push(e);
    }
    return [...gruppen.entries()].filter(([, l]) => l.length).map(([k, l]) => ({ kategorie: k, eintraege: l.sort((a, b) => String(a.titel).localeCompare(String(b.titel), 'de')) }));
  }

  let wurzel = null, kategorien = {}, eintraege = [], laeuft = false, bearbeite = null, hinweis = null;

  function setHinweis(text, art) { hinweis = text ? { text, art } : null; render(); }

  async function laden() {
    if (!wurzel) init();
    if (!wurzel) return;
    if (typeof bzSession !== 'undefined' && !bzSession) { setHinweis('Bitte zuerst anmelden.', 'fehler'); return; }
    try {
      const d = await bzRuf('GET', '/app/admin/wissen');
      eintraege = d.eintraege || [];
      kategorien = d.kategorien || {};
      render();
    } catch (e) { setHinweis(fehlerText(e), 'fehler'); }
  }

  async function aktion(id, op, body) {
    if (laeuft) return;
    laeuft = true;
    try {
      await bzRuf('POST', `/app/admin/wissen/${encodeURIComponent(id)}/${op}`, body);
      bearbeite = null;
      setHinweis(op === 'veroeffentlichen' ? 'Veröffentlicht. Monteure und Assistent sehen jetzt diese Fassung.' : op === 'archivieren' ? 'Archiviert.' : 'Gespeichert.', 'ok');
      await laden();
    } catch (e) {
      setHinweis(fehlerText(e), 'fehler');
    } finally { laeuft = false; }
  }

  async function neuerEintrag(form) {
    if (laeuft) return;
    laeuft = true;
    try {
      await bzRuf('POST', '/app/admin/wissen', { kategorie: form.kategorie.value, titel: form.titel.value, text: form.text.value });
      setHinweis('Entwurf angelegt. Erst „Veröffentlichen“ macht ihn verbindlich.', 'ok');
      await laden();
    } catch (e) { setHinweis(fehlerText(e), 'fehler'); }
    finally { laeuft = false; }
  }

  function eintragKarte(e) {
    const karte = el('div', null, 'wp-card');
    karte.appendChild(el('strong', e.titel));
    karte.appendChild(el('div', statusText(e), 'wp-sub'));
    karte.appendChild(el('div', `Zuletzt geändert von ${e.aktualisiertVon || '–'} am ${e.aktualisiertAm || '–'}`, 'wp-sub'));
    if (bearbeite === e.id) {
      const f = el('div', null, 'wp-form');
      const titel = el('input'); titel.value = e.titel; titel.maxLength = 120; titel.setAttribute('aria-label', 'Titel');
      const text = el('textarea'); text.value = e.text; text.maxLength = 4000; text.rows = 4; text.setAttribute('aria-label', 'Text');
      f.appendChild(titel); f.appendChild(text);
      f.appendChild(btn('Speichern', () => aktion(e.id, 'aendern', { kategorie: e.kategorie, titel: titel.value, text: text.value, version: e.version })));
      f.appendChild(btn('Abbrechen', () => { bearbeite = null; render(); }));
      karte.appendChild(f);
    } else if (e.status !== 'archiviert') {
      const zeile = el('div', null, 'wp-aktionen');
      zeile.appendChild(btn('Bearbeiten', () => { bearbeite = e.id; render(); }));
      if (e.status !== 'veroeffentlicht' || e.live?.version !== e.version) zeile.appendChild(btn('Veröffentlichen', () => aktion(e.id, 'veroeffentlichen', { version: e.version })));
      zeile.appendChild(btn('Archivieren', () => aktion(e.id, 'archivieren', { version: e.version })));
      karte.appendChild(zeile);
    }
    karte.appendChild(el('p', e.text, 'wp-text'));
    if (e.status === 'veroeffentlicht' && e.live) {
      // P8: Übersetzungen je Sprache. Nur auf ausdrückliche Anforderung; ohne Übersetzungsdienst bleibt der Status sichtbar.
      karte.appendChild(el('div', uebersetzungsZeile(e), 'wp-sub'));
      const zeile = el('div', null, 'wp-aktionen');
      const sel = el('select'); sel.setAttribute('aria-label', 'Sprache für Übersetzung');
      for (const k of SPRACHEN_UEBERSETZUNG) { const o = el('option', SPRACHEN_NAME[k]); o.value = k; sel.appendChild(o); }
      zeile.appendChild(sel);
      zeile.appendChild(btn('Übersetzung anfordern', () => uebersetzen(e.id, sel.value)));
      karte.appendChild(zeile);
    }
    return karte;
  }

  function render() {
    if (!wurzel) return;
    wurzel.textContent = '';
    wurzel.appendChild(el('p', 'Betriebsregeln, Zuständigkeiten und Abläufe. Monteure und der Assistent sehen nur veröffentlichte Fassungen.', 'wp-sub'));
    if (hinweis) wurzel.appendChild(el('div', hinweis.text, hinweis.art === 'fehler' ? 'wp-fehler' : 'wp-ok'));

    const form = el('form', null, 'wp-form');
    const kat = el('select'); kat.name = 'kategorie'; kat.setAttribute('aria-label', 'Kategorie');
    for (const [k, v] of Object.entries(kategorien)) { const o = el('option', v); o.value = k; kat.appendChild(o); }
    const titel = el('input'); titel.name = 'titel'; titel.placeholder = 'Titel'; titel.maxLength = 120; titel.setAttribute('aria-label', 'Titel');
    const text = el('textarea'); text.name = 'text'; text.placeholder = 'Text'; text.maxLength = 4000; text.rows = 3; text.setAttribute('aria-label', 'Text');
    form.appendChild(kat); form.appendChild(titel); form.appendChild(text);
    form.appendChild(btn('Entwurf anlegen', () => neuerEintrag({ kategorie: kat, titel, text })));
    wurzel.appendChild(form);

    if (!eintraege.length) { wurzel.appendChild(el('p', 'Noch kein Betriebswissen angelegt.', 'wp-sub')); return; }
    for (const g of gruppieren(eintraege, kategorien)) {
      wurzel.appendChild(el('h3', kategorien[g.kategorie] || g.kategorie));
      for (const e of g.eintraege) wurzel.appendChild(eintragKarte(e));
    }
  }

  function init() {
    wurzel = document.getElementById('wissen-inhalt');
    if (wurzel && !wurzel.dataset.bereit) { wurzel.dataset.bereit = '1'; render(); }
  }

  global.OfficeWissen = { laden, init, _test: { statusText, gruppieren, fehlerText, uebersetzungsZeile } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window);
