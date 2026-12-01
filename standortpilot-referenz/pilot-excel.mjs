// Excel-Endkontrolle (nur lesend): liest eingefuegte Zellen (JSON), schickt sie an die Pilot-Route und zeigt das Ergebnis.
// Schreibt nichts. Sitzung nur im Arbeitsspeicher. Alle Texte per textContent.

export const ERLAUBTE_KATEGORIEN = ['ÜBEREINSTIMMUNG', 'ABWEICHUNG', 'FEHLENDE BAUSTELLE', 'DOPPELTE EINTEILUNG', 'TERMINPROBLEM', 'UNGEKLÄRT', 'NICHT VERGLEICHBAR'];

// Prueft die eingefuegten Zellen: Liste von Objekten mit maId, datum (YYYY-MM-DD) und text.
export function parseZellen(text) {
  let daten;
  try { daten = JSON.parse(String(text || '')); } catch { return { ok: false, grund: 'kein gueltiges JSON' }; }
  if (!Array.isArray(daten)) return { ok: false, grund: 'erwartet wird eine Liste' };
  if (daten.length > 2000) return { ok: false, grund: 'hoechstens 2000 Zellen' };
  for (const [i, z] of daten.entries()) {
    if (!z || typeof z !== 'object') return { ok: false, grund: 'Zelle ' + (i + 1) + ' ist kein Objekt' };
    if (z.maId === undefined || z.maId === null || String(z.maId) === '') return { ok: false, grund: 'Zelle ' + (i + 1) + ': maId fehlt' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(z.datum || ''))) return { ok: false, grund: 'Zelle ' + (i + 1) + ': datum ungueltig' };
    if (typeof z.text !== 'string') return { ok: false, grund: 'Zelle ' + (i + 1) + ': text fehlt' };
  }
  return { ok: true, zellen: daten };
}

export function baueExcelBody(von, bis, zellen) {
  return { von, bis, zellen };
}

export function starteSeite(doc = globalThis.document, fetchImpl = globalThis.fetch) {
  const $ = id => doc.getElementById(id);
  const basis = $('ex-basis'), token = $('ex-token'), von = $('ex-von'), bis = $('ex-bis');
  const eingabe = $('ex-zellen'), laden = $('ex-pruefen'), meldung = $('ex-meldung'), ausgabe = $('ex-ausgabe');
  if (!laden) return;

  const zelle = (typ, t) => { const e = doc.createElement(typ); e.textContent = t; return e; };
  const tabelle = (kopf, zeilen) => {
    const t = doc.createElement('table');
    const k = doc.createElement('tr');
    for (const h of kopf) k.append(zelle('th', h));
    t.append(k);
    for (const z of zeilen) { const r = doc.createElement('tr'); for (const c of z) r.append(zelle('td', c)); t.append(r); }
    return t;
  };

  laden.addEventListener('click', async () => {
    const p = parseZellen(eingabe.value);
    if (!p.ok) { meldung.textContent = 'Eingabe nicht gueltig: ' + p.grund; ausgabe.replaceChildren(); return; }
    meldung.textContent = 'Pruefe ' + p.zellen.length + ' Zellen ...';
    const res = await fetchImpl(basis.value.replace(/\/+$/, '') + '/app/admin/pilot/excel', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + token.value, 'Content-Type': 'application/json' },
      body: JSON.stringify(baueExcelBody(von.value, bis.value, p.zellen)),
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    ausgabe.replaceChildren();
    if (res.status !== 200) { meldung.textContent = 'Pruefung nicht moeglich: ' + ((data && data.error) || res.status); return; }
    meldung.textContent = 'Nur Vergleich, keine Aenderung. Plan-Version ' + (data.planVersion ?? 'fehlt');
    const sum = doc.createElement('p');
    sum.textContent = ERLAUBTE_KATEGORIEN.map(k => k + ': ' + ((data.zusammenfassung && data.zusammenfassung[k]) ?? 0)).join(' · ');
    ausgabe.append(sum);
    ausgabe.append(tabelle(['Monteur', 'Datum', 'Slot', 'Excel-Text', 'Ergebnis'],
      (data.zeilen || []).map(z => [String(z.maId ?? ''), z.datum ?? '', String(z.slot ?? ''), z.excelText ?? '', z.ergebnis])));
  });
}

if (typeof document !== 'undefined' && document.getElementById('ex-pruefen')) starteSeite();
