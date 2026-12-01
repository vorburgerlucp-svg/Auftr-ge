// Oberflaeche fuer die Pilot-Disposition: Vorschau anzeigen, nach ausdruecklicher Bestaetigung freigeben.
// Die Seite schreibt nicht selbst. Sie ruft nur die Route /app/admin/pilot/dispo auf.
// Sitzung (Bearer) wird nur im Arbeitsspeicher dieser Seite gehalten und nie dauerhaft abgelegt.

export function neueRequestId(cryptoImpl = globalThis.crypto) {
  const b = new Uint8Array(12);
  cryptoImpl.getRandomValues(b);
  return 'req-' + Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

// Freigabe-Body aus der angezeigten Vorschau. Die Schreibliste wird mitgeschickt, damit eine Wiederholung eindeutig pruefbar ist.
export function baueFreigabeBody(vorschau, von, bis, requestId) {
  return {
    requestId, von, bis,
    fingerprint: vorschau.fingerprint,
    planVersion: vorschau.planVersion,
    planSha256: vorschau.planSha256,
    schreibeplan: vorschau.schreibeplan,
  };
}

export function starteSeite(doc = globalThis.document, fetchImpl = globalThis.fetch) {
  const $ = id => doc.getElementById(id);
  const basis = $('pd-basis'), token = $('pd-token'), von = $('pd-von'), bis = $('pd-bis');
  const laden = $('pd-laden'), ausgabe = $('pd-ausgabe'), meldung = $('pd-meldung');
  const bestaetigung = $('pd-bestaetigung'), freigabe = $('pd-freigabe');
  if (!laden) return;
  let vorschau = null;

  const text = (el, t) => { el.textContent = t; };
  const zelle = (typ, t) => { const e = doc.createElement(typ); e.textContent = t; return e; };
  const tabelle = (kopf, zeilen) => {
    const t = doc.createElement('table');
    const k = doc.createElement('tr');
    for (const h of kopf) k.append(zelle('th', h));
    t.append(k);
    for (const z of zeilen) { const r = doc.createElement('tr'); for (const c of z) r.append(zelle('td', c)); t.append(r); }
    return t;
  };
  const kopfAufbau = (titel, el) => { const h = doc.createElement('h3'); h.textContent = titel; el.append(h); };

  async function api(pfad, init = {}) {
    const res = await fetchImpl(basis.value.replace(/\/+$/, '') + pfad, {
      ...init,
      headers: { 'Authorization': 'Bearer ' + token.value, 'Content-Type': 'application/json', ...(init.headers || {}) },
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { status: res.status, data };
  }

  function zeigeVorschau(v) {
    ausgabe.replaceChildren();
    kopfAufbau('Auftraege', ausgabe);
    ausgabe.append(tabelle(['Auftrag', 'Status', 'Benoetigt', 'Vorschlaege', 'Fehlend'],
      v.status.map(s => [s.auftrag, s.status, String(s.benoetigt ?? ''), String(s.vorschlaege ?? 0), String(s.fehlend ?? 0)])));
    kopfAufbau('Vorgeschlagene Eintraege (' + v.schreibAnzahl + ')', ausgabe);
    ausgabe.append(tabelle(['Datum', 'Auftrag', 'Monteur', 'Quelle', 'Startzeit'],
      v.zeilen.flatMap(z => z.vorgeschlagen.map(x => [z.datum, z.auftrag, String(x.maId), x.quelle, z.startzeit ?? 'fehlt']))));
    if (v.konflikte.length) {
      kopfAufbau('Konflikte', ausgabe);
      ausgabe.append(tabelle(['Typ', 'Datum', 'Monteur', 'Grund'], v.konflikte.map(k => [k.typ, k.datum ?? '', String(k.maId ?? ''), k.grund ?? ''])));
    }
    if (v.doppelt.length) {
      kopfAufbau('Doppelbelegung', ausgabe);
      ausgabe.append(tabelle(['Monteur', 'Datum', 'Baustellen'], v.doppelt.map(d => [String(d.maId), d.datum, d.bsIds.join(' / ')])));
    }
    if (!v.schreibAnzahl) text(meldung, 'Keine neuen Eintraege vorgeschlagen.');
    bestaetigung.disabled = !v.schreibAnzahl;
    bestaetigung.checked = false;
    freigabe.disabled = true;
  }

  laden.addEventListener('click', async () => {
    text(meldung, 'Lade Vorschau ...');
    const r = await api('/app/admin/pilot/dispo?von=' + encodeURIComponent(von.value) + '&bis=' + encodeURIComponent(bis.value));
    if (r.status !== 200) { vorschau = null; text(meldung, 'Vorschau nicht moeglich: ' + (r.data?.error || r.status)); ausgabe.replaceChildren(); return; }
    vorschau = r.data;
    zeigeVorschau(vorschau);
    text(meldung, 'Vorschau vom ' + new Date().toLocaleString('de-CH') + ' · Plan-Version ' + (vorschau.planVersion ?? 'fehlt'));
  });

  bestaetigung.addEventListener('change', () => { freigabe.disabled = !bestaetigung.checked || !vorschau; });

  freigabe.addEventListener('click', async () => {
    if (!vorschau || !bestaetigung.checked) return;
    freigabe.disabled = true;
    text(meldung, 'Freigabe wird geprueft und gespeichert ...');
    const body = baueFreigabeBody(vorschau, von.value, bis.value, neueRequestId());
    const r = await api('/app/admin/pilot/dispo/freigabe', { method: 'POST', body: JSON.stringify(body) });
    if (r.status === 200) {
      text(meldung, (r.data.duplicate ? 'Bereits freigegeben (keine doppelte Buchung). ' : 'Freigegeben. ') + 'Neue Plan-Version ' + (r.data.version ?? '') + ', Backup ' + (r.data.backupId ?? ''));
      vorschau = null; ausgabe.replaceChildren(); bestaetigung.checked = false;
    } else {
      text(meldung, 'Freigabe abgelehnt: ' + (r.data?.error || r.status) + '. Bitte Vorschau neu laden.');
      freigabe.disabled = false;
    }
  });
}

if (typeof document !== 'undefined' && document.getElementById('pd-laden')) starteSeite();
