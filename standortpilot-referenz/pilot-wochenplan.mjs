// Schlanke Wochenansicht fuer den Standortpilot. Nur lesend: arbeitet auf einem geladenen Export (state als JSON),
// verbindet sich mit keiner Datenbank und schreibt nichts. Die Hauptansicht index.html bleibt unveraendert.

const TAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

export function montagVon(iso) {
  const d = new Date(iso + 'T12:00:00Z');
  const wd = (d.getUTCDay() + 6) % 7;            // Montag = 0
  d.setUTCDate(d.getUTCDate() - wd);
  return d.toISOString().slice(0, 10);
}

// Montag der Woche mit dem juengsten Plan-Eintrag; null, wenn der Plan leer ist.
export function neuesteWoche(state = {}) {
  const tage = Object.entries(state.plan || {})
    .filter(([datum, tag]) => /^\d{4}-\d{2}-\d{2}$/.test(datum) && Object.values(tag || {}).some(e => e && typeof e === 'object'))
    .map(([datum]) => datum)
    .sort();
  return tage.length ? montagVon(tage[tage.length - 1]) : null;
}

function tageAb(mon) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(mon + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
}

const alsId = v => String(v);

/**
 * Baut das Raster Monteur x Tag. Rein funktional, ohne DOM.
 * Rot (warnung) nur bei echten Problemen: Terminabweichung oder Einsatz auf unbekannter Baustelle.
 */
export function baueWochenRaster(state = {}, datum) {
  const mon = montagVon(datum);
  const tage = tageAb(mon);
  const baustellen = new Map((state.baustellen || []).map(b => [alsId(b.id), b]));
  const monteure = (state.mitarbeiter || [])
    .filter(m => m && m.vorname && !m.abgemeldet)
    .sort((a, b) => (a.vorname + ' ' + (a.nachname || '')).localeCompare(b.vorname + ' ' + (b.nachname || ''), 'de', { sensitivity: 'base' }));

  const zeilen = monteure.map(m => {
    const zellen = tage.map(tag => {
      const eintraege = Object.entries((state.plan || {})[tag] || {})
        .filter(([key, e]) => e && alsId(e.maId) === alsId(m.id) && !key.startsWith('hotel_') && e.bsId != null)
        .map(([, e]) => e);
      const status = Object.values((state.plan || {})[tag] || {})
        .find(e => e && alsId(e.maId) === alsId(m.id) && e.bsId == null && e.status);
      const texte = eintraege.map(e => {
        const bs = baustellen.get(alsId(e.bsId));
        return { name: bs ? (bs.name || alsId(e.bsId)) : 'Baustelle fehlt', unbekannt: !bs, termin: Boolean(e.terminAbweichung) };
      });
      const warnung = texte.some(t => t.unbekannt || t.termin);
      return {
        tag,
        text: texte.map(t => t.name).join(' / ') || (status ? String(status.status) : ''),
        warnung,
        warnGrund: texte.some(t => t.unbekannt) ? 'Baustelle fehlt' : texte.some(t => t.termin) ? 'Termin weicht ab' : null,
        anzahl: eintraege.length,
      };
    });
    return { maId: alsId(m.id), name: [m.vorname, m.nachname].filter(Boolean).join(' '), zellen };
  });

  const kopf = tage.map((tag, i) => ({ tag, label: TAGE[i], wochenende: i >= 5 }));
  return { montag: mon, kopf, zeilen };
}

// Nur im Browser: Datei laden und als Tabelle zeigen. Alle Texte werden als textContent gesetzt.
export function starteSeite(doc = globalThis.document) {
  const eingabe = doc.getElementById('wp-datei');
  const datum = doc.getElementById('wp-datum');
  const ziel = doc.getElementById('wp-raster');
  const meldung = doc.getElementById('wp-meldung');
  if (!eingabe || !ziel) return;
  let state = null;

  const zeichne = () => {
    ziel.replaceChildren();
    if (!state) { meldung.textContent = 'Bitte einen Datenexport (JSON) laden.'; return; }
    const r = baueWochenRaster(state, datum.value || new Date().toISOString().slice(0, 10));
    meldung.textContent = 'KW-Montag ' + r.montag + ' · ' + r.zeilen.length + ' Monteure';
    const tabelle = doc.createElement('table');
    const kopfZeile = doc.createElement('tr');
    kopfZeile.append(zelle('th', 'Monteur'));
    for (const k of r.kopf) kopfZeile.append(zelle('th', k.label + ' ' + k.tag.slice(8), k.wochenende ? 'we' : ''));
    tabelle.append(kopfZeile);
    for (const z of r.zeilen) {
      const tr = doc.createElement('tr');
      tr.append(zelle('td', z.name, 'name'));
      for (const c of z.zellen) {
        const td = zelle('td', c.text, c.warnung ? 'warn' : '');
        if (c.warnGrund) td.title = c.warnGrund;
        tr.append(td);
      }
      tabelle.append(tr);
    }
    ziel.append(tabelle);
    function zelle(typ, text, klasse = '') {
      const el = doc.createElement(typ);
      el.textContent = text;
      if (klasse) el.className = klasse;
      return el;
    }
  };

  eingabe.addEventListener('change', async () => {
    const datei = eingabe.files?.[0];
    if (!datei) return;
    try {
      state = JSON.parse(await datei.text());
      // Beim Laden auf die Woche des juengsten Eintrags springen; ohne Eintraege bleibt die aktuelle Woche.
      datum.value = neuesteWoche(state) || new Date().toISOString().slice(0, 10);
    } catch {
      state = null;
      meldung.textContent = 'Datei ist kein gültiger Export.';
      ziel.replaceChildren();
      return;
    }
    zeichne();
  });
  datum.addEventListener('change', zeichne);
}

if (typeof document !== 'undefined' && document.getElementById('wp-datei')) starteSeite();
