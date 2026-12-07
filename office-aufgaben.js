// Büro-Aufgaben (P5): Kanban-Ansicht und To-do-Übersicht auf demselben Datenbestand.
// Nutzt GET/POST /app/admin/todos und POST /app/admin/todos/:id/aendern. Keine eigene Datenhaltung.
(function (global) {
  'use strict';
  const STATUS = [['open', 'Offen'], ['processing', 'In Bearbeitung'], ['completed', 'Erledigt'], ['closed', 'Geschlossen']];
  const STATUS_TEXT = Object.fromEntries(STATUS);
  const PRIO = { 1: 'P1', 2: 'P2' };
  // bzSession ist eine let-Variable der Seite (kein window-Eigenschaft).
  const sitzung = () => (typeof bzSession !== 'undefined' && bzSession) || null;
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n; };
  const btn = (text, fn, cls = 'wp-btn') => { const b = el('button', text, cls); b.type = 'button'; b.onclick = fn; return b; };
  const feld = (label, eingabe) => { const l = el('label', null, 'au-feld'); l.append(el('span', label), eingabe); return l; };
  const datum = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? m[3] + '.' + m[2] + '.' + m[1] : ''; };
  const heute = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date());

  const zustand = { aufgaben: [], sites: [], filter: { siteId: '', status: '', priority: '', zustaendig: '' }, meldung: '', fehler: '', ansicht: 'kanban', geladen: false };
  let wurzeln = {};

  async function laden(ansicht) {
    if (ansicht) zustand.ansicht = ansicht;
    const hoch = zustand.ansicht === 'kanban' ? wurzeln.kanban : wurzeln.todo;
    if (!hoch) return;
    if (!sitzung()) { hoch.textContent = ''; hoch.append(el('p', 'Bitte zuerst im Bereich Wochenplanung im Büro anmelden.', 'notice')); return; }
    try {
      const d = new Date(), von = heute(), bis = new Date(Date.now() + 86400000 * 1).toISOString().slice(0, 10);
      const [aufg, plan] = await Promise.all([
        global.bzCall('GET', '/app/admin/todos'),
        global.bzCall('GET', '/app/admin/planning?from=' + von + '&to=' + bis).catch(() => ({ sites: [] })),
      ]);
      zustand.aufgaben = aufg.todos || [];
      zustand.sites = (plan.sites || []).map(s => ({ id: String(s.id), name: s.name }));
      zustand.fehler = '';
      zustand.geladen = true;
    } catch (e) {
      if (e && e.code === 'session_changed') return;
      zustand.fehler = 'Aufgaben konnten nicht geladen werden. Bitte erneut versuchen.';
    }
    zeichnen();
  }

  function sitename(id) { const s = zustand.sites.find(x => x.id === String(id)); return s ? s.name : (id ? 'Baustelle ' + id : 'ohne Baustelle'); }

  function gefiltert() {
    const f = zustand.filter;
    return zustand.aufgaben.filter(t =>
      (!f.siteId || String(t.bsId) === f.siteId) &&
      (!f.status || t.status === f.status) &&
      (!f.priority || String(t.priority) === f.priority) &&
      (!f.zustaendig || String(t.zustaendig || '').toLowerCase().includes(f.zustaendig.toLowerCase())));
  }

  function filterLeiste(hoch) {
    const leiste = el('div', null, 'au-leiste');
    const site = document.createElement('select');
    site.append(new Option('Alle Baustellen', ''));
    for (const s of zustand.sites) site.append(new Option(s.name, s.id));
    site.value = zustand.filter.siteId;
    site.onchange = () => { zustand.filter.siteId = site.value; zeichnen(); };
    const status = document.createElement('select');
    status.append(new Option('Alle Status', ''));
    for (const [v, t] of STATUS) status.append(new Option(t, v));
    status.value = zustand.filter.status;
    status.onchange = () => { zustand.filter.status = status.value; zeichnen(); };
    const prio = document.createElement('select');
    for (const [v, t] of [['', 'Alle Prioritäten'], ['1', 'P1'], ['2', 'P2'], ['0', 'ohne Priorität']]) prio.append(new Option(t, v));
    prio.value = zustand.filter.priority;
    prio.onchange = () => { zustand.filter.priority = prio.value; zeichnen(); };
    const zust = document.createElement('input'); zust.type = 'search'; zust.placeholder = 'Zuständig'; zust.value = zustand.filter.zustaendig;
    zust.oninput = () => { zustand.filter.zustaendig = zust.value; zeichnen(); };
    leiste.append(feld('Baustelle', site), feld('Status', status), feld('Priorität', prio), feld('Zuständig', zust));
    hoch.append(leiste);
  }

  function karte(t) {
    const k = el('article', null, 'au-karte');
    const kopf = el('div', null, 'au-karte-kopf');
    if (PRIO[t.priority]) kopf.append(el('span', PRIO[t.priority], 'au-prio au-prio-' + t.priority));
    kopf.append(el('strong', t.text || 'ohne Text'));
    k.append(kopf);
    k.append(el('div', sitename(t.bsId), 'au-meta'));
    const zeile = [t.zustaendig ? 'Zuständig: ' + t.zustaendig : 'Ohne Zuständigkeit', t.dueDate ? 'fällig ' + datum(t.dueDate) + (t.dueTime ? ' ' + t.dueTime : '') : 'ohne Fälligkeit'];
    k.append(el('div', zeile.join(' · '), 'au-meta'));
    if (t.notiz) k.append(el('div', t.notiz, 'au-meta'));
    const aktionen = el('div', null, 'au-aktionen');
    if (t.status !== 'processing' && t.status !== 'completed' && t.status !== 'closed') aktionen.append(btn('In Bearbeitung', () => statusSetzen(t, 'processing')));
    if (t.status !== 'completed' && t.status !== 'closed') aktionen.append(btn('Erledigt', () => statusSetzen(t, 'completed')));
    if (t.status === 'completed') aktionen.append(btn('Schliessen', () => statusSetzen(t, 'closed')));
    if (t.status === 'completed' || t.status === 'processing') aktionen.append(btn('Wieder öffnen', () => statusSetzen(t, 'open')));
    aktionen.append(btn('Bearbeiten', () => bearbeiten(t)));
    k.append(aktionen);
    return k;
  }

  async function statusSetzen(t, status) {
    await aendern(t, { status });
  }

  async function aendern(t, patch) {
    try {
      const r = await global.bzCall('POST', '/app/admin/todos/' + encodeURIComponent(t.id) + '/aendern', { ...patch, expectedVersion: t.version });
      zustand.meldung = 'Gespeichert: ' + (r.aufgabe?.text || t.text);
      zustand.fehler = '';
      await laden();
    } catch (e) {
      if (e && e.code === 'session_changed') return;
      zustand.fehler = e && e.code === 'version_konflikt' ? 'Die Aufgabe wurde inzwischen geändert. Bitte neu laden und erneut prüfen.' : 'Die Änderung konnte nicht gespeichert werden.';
      zeichnen();
    }
  }

  function bearbeiten(t) {
    const form = el('form', null, 'au-formular');
    const text = document.createElement('input'); text.value = t.text || ''; text.maxLength = 300; text.required = true;
    const notiz = document.createElement('textarea'); notiz.value = t.notiz || ''; notiz.maxLength = 1000; notiz.rows = 2;
    const site = document.createElement('select'); site.append(new Option('ohne Baustelle', ''));
    for (const s of zustand.sites) site.append(new Option(s.name, s.id));
    site.value = t.bsId == null ? '' : String(t.bsId);
    const zust = document.createElement('input'); zust.value = t.zustaendig || ''; zust.maxLength = 80;
    const prio = document.createElement('select');
    for (const [v, tx] of [['0', 'ohne Priorität'], ['1', 'P1'], ['2', 'P2']]) prio.append(new Option(tx, v));
    prio.value = String(t.priority || 0);
    const faellig = document.createElement('input'); faellig.type = 'date'; faellig.value = t.dueDate || '';
    const uhr = document.createElement('input'); uhr.type = 'time'; uhr.value = t.dueTime || '';
    form.append(feld('Text', text), feld('Baustelle', site), feld('Zuständig', zust), feld('Priorität', prio), feld('Fällig am', faellig), feld('Uhrzeit', uhr), feld('Notiz', notiz));
    const speichern = btn('Speichern', () => {}, 'wp-btn au-primaer'); speichern.type = 'submit';
    form.append(speichern, btn('Abbrechen', () => zeichnen()));
    form.onsubmit = async ev => {
      ev.preventDefault();
      await aendern(t, { expectedVersion: t.version, text: text.value.trim(), bsId: site.value ? site.value : null, zustaendig: zust.value.trim(), priority: Number(prio.value), dueDate: faellig.value || null, dueTime: uhr.value || null, notiz: notiz.value.trim() });
    };
    return zeigeFormular(t.id, form);
  }
  let offenesFormular = null;
  function zeigeFormular(id, form) { offenesFormular = { id, form }; zeichnen(); }

  function neuFormular() {
    const form = el('form', null, 'au-formular');
    const text = document.createElement('input'); text.maxLength = 300; text.required = true; text.placeholder = 'Was ist zu tun?';
    const site = document.createElement('select'); site.append(new Option('ohne Baustelle', ''));
    for (const s of zustand.sites) site.append(new Option(s.name, s.id));
    const zust = document.createElement('input'); zust.maxLength = 80; zust.placeholder = 'Name';
    const prio = document.createElement('select');
    for (const [v, tx] of [['0', 'ohne Priorität'], ['1', 'P1'], ['2', 'P2']]) prio.append(new Option(tx, v));
    const faellig = document.createElement('input'); faellig.type = 'date';
    const uhr = document.createElement('input'); uhr.type = 'time';
    const notiz = document.createElement('textarea'); notiz.maxLength = 1000; notiz.rows = 2;
    form.append(feld('Text', text), feld('Baustelle', site), feld('Zuständig', zust), feld('Priorität', prio), feld('Fällig am', faellig), feld('Uhrzeit', uhr), feld('Notiz', notiz));
    const sende = btn('Aufgabe anlegen', async () => {}, 'wp-btn au-primaer'); sende.type = 'submit';
    form.append(sende, btn('Abbrechen', () => { offenesFormular = null; zeichnen(); }));
    form.onsubmit = async ev => {
      ev.preventDefault();
      try {
        await global.bzCall('POST', '/app/admin/todos', { text: text.value.trim(), bsId: site.value || null, zustaendig: zust.value.trim(), priority: Number(prio.value), dueDate: faellig.value || null, dueTime: uhr.value || null, notiz: notiz.value.trim() });
        offenesFormular = null; zustand.meldung = 'Aufgabe angelegt.'; zustand.fehler = '';
        await laden();
      } catch (e) {
        if (e && e.code === 'session_changed') return;
        zustand.fehler = 'Die Aufgabe konnte nicht angelegt werden. Bitte Angaben prüfen.';
        zeichnen();
      }
    };
    return form;
  }

  function zeichnen() {
    const hoch = zustand.ansicht === 'kanban' ? wurzeln.kanban : wurzeln.todo;
    if (!hoch) return;
    hoch.textContent = '';
    if (!sitzung()) { hoch.append(el('p', 'Bitte zuerst im Bereich Wochenplanung im Büro anmelden.', 'notice')); return; }
    const kopf = el('div', null, 'au-kopf');
    kopf.append(el('strong', zustand.ansicht === 'kanban' ? 'Kanban' : 'To-do-Übersicht'), el('span', zustand.aufgaben.length + ' Aufgaben', 'au-meta'));
    kopf.append(btn(offenesFormular && offenesFormular.id === 'neu' ? 'Schliessen' : '+ Neue Aufgabe', () => { offenesFormular = offenesFormular && offenesFormular.id === 'neu' ? null : { id: 'neu', form: neuFormular() }; zeichnen(); }));
    kopf.append(btn('↻ Aktualisieren', () => laden()));
    hoch.append(kopf);
    if (offenesFormular) hoch.append(offenesFormular.form);
    if (zustand.meldung) hoch.append(el('p', zustand.meldung, 'au-ok'));
    if (zustand.fehler) hoch.append(el('p', zustand.fehler, 'wp-fehler'));
    filterLeiste(hoch);
    const liste = gefiltert();
    if (zustand.ansicht === 'kanban') {
      const spalten = el('div', null, 'au-spalten');
      for (const [status, titel] of STATUS) {
        const sp = el('section', null, 'au-spalte');
        const items = liste.filter(t => t.status === status);
        sp.append(el('h3', titel + ' (' + items.length + ')'));
        if (!items.length) sp.append(el('p', 'Keine Aufgaben.', 'au-meta'));
        for (const t of items) sp.append(karte(t));
        spalten.append(sp);
      }
      hoch.append(spalten);
    } else {
      const tabelle = el('table', null, 'au-tabelle');
      const kopfZeile = el('tr');
      for (const h of ['Aufgabe', 'Baustelle', 'Zuständig', 'Priorität', 'Fällig', 'Status', '']) kopfZeile.append(el('th', h));
      tabelle.append(kopfZeile);
      const sortiert = liste.slice().sort((a, b) => (b.priority || 0) - (a.priority || 0) || String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')));
      for (const t of sortiert) {
        const z = el('tr');
        z.append(el('td', t.text), el('td', sitename(t.bsId)), el('td', t.zustaendig || '–'), el('td', PRIO[t.priority] || '–'), el('td', t.dueDate ? datum(t.dueDate) + (t.dueTime ? ' ' + t.dueTime : '') : '–'), el('td', STATUS_TEXT[t.status] || t.status));
        const aktion = el('td');
        if (t.status !== 'completed' && t.status !== 'closed') aktion.append(btn('Erledigt', () => statusSetzen(t, 'completed')));
        aktion.append(btn('Bearbeiten', () => bearbeiten(t)));
        z.append(aktion);
        tabelle.append(z);
      }
      if (!sortiert.length) hoch.append(el('p', 'Keine Aufgaben für diese Auswahl.', 'notice'));
      else hoch.append(tabelle);
    }
  }

  function init() {
    wurzeln.kanban = document.getElementById('kanban-inhalt');
    wurzeln.todo = document.getElementById('todo-inhalt');
  }
  global.OfficeAufgaben = { laden, init };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window);
