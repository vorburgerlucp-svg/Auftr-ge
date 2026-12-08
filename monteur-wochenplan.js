// Zwei-Wochen-Ansicht des Einsatzplans (Paket 3).
// Reine Darstellung der vorhandenen Plandaten (state.plan). Keine KI-Aufrufe.
// Die reinen Funktionen unten werden auch von test/wochenplan-zwei-wochen.test.mjs geprüft.

const WP_PALETTE = ['#4b9fe8', '#e8b84b', '#4be88a', '#e87a4b', '#b84be8', '#4be8d4', '#e84b8a', '#a8c24b'];
const WP_ABWESENHEIT_FARBE = '#8a8f98';

// Datum als YYYY-MM-DD in lokaler Zeit (Europe/Zurich im Browser des Monteurs).
function wpIso(d) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// Stabile Farbe je Baustelle: vorhandene Farbe gewinnt, sonst feste Palette nach Baustellen-ID.
function wpFarbe(bsId, farbeHex) {
  if (farbeHex) return farbeHex;
  const n = Math.abs(parseInt(bsId, 10) || 0);
  return WP_PALETTE[n % WP_PALETTE.length];
}

// Zwei Reihen à sieben Tage, Montag bis Sonntag: obere Reihe = Woche ab baseMonday, untere = folgende Woche.
function wpZweiWochen(baseMonday, heuteIso) {
  const reihen = [];
  for (let w = 0; w < 2; w++) {
    const tage = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(baseMonday.getFullYear(), baseMonday.getMonth(), baseMonday.getDate() + w * 7 + i);
      const ds = wpIso(d);
      tage.push({ ds, d, heute: ds === heuteIso, wochenende: i >= 5 });
    }
    reihen.push(tage);
  }
  return reihen;
}

// Was der Monteur an einem Tag hat: Abwesenheit (Ferien etc.), Baustelle oder frei.
function wpTagModell(plan, maId, ds, baustellen) {
  const tag = (plan && plan[ds]) || {};
  const status = tag['status_ma' + maId];
  if (status) {
    return { typ: 'abwesenheit', titel: status.status || 'Abwesenheit', farbe: status.farbeHex || WP_ABWESENHEIT_FARBE, bsId: null, startzeit: '', kollegen: [], adresse: '', abfahrt: '', ansprechpartner: [] };
  }
  const e = tag['ma' + maId + '_' + ds];
  if (!e) {
    return { typ: 'frei', titel: 'frei', farbe: null, bsId: null, startzeit: '', kollegen: [], adresse: '', abfahrt: '', ansprechpartner: [] };
  }
  const bs = (baustellen || []).find(b => String(b.id) === String(e.bsId));
  const kollegen = Object.values(tag)
    .filter(x => x && String(x.bsId) === String(e.bsId) && String(x.maId) !== String(maId))
    .map(x => String(x.maId));
  return {
    typ: 'baustelle',
    titel: (bs && bs.name) || e.siteName || 'Baustelleninformationen nicht verfügbar',
    farbe: wpFarbe(e.bsId, e.farbeHex || (bs && bs.farbeHex)),
    bsId: bs ? bs.id : null,
    startzeit: e.startzeit || (bs && bs.startzeit) || '',
    provisorisch: e.provisorisch === true,
    kollegen,
    adresse: String(e.adresse || (bs && bs.adresse) || ''),
    abfahrt: String(e.abfahrt || ''),
    ansprechpartner: Array.isArray(e.ansprechpartner) ? e.ansprechpartner : [],
  };
}

// Legende: je Baustelle eine Farbe, plus Ferien/Abwesenheit, nur wenn in den zwei Wochen vorkommend.
function wpLegende(reihen, maId, plan, baustellen) {
  const gesehen = new Map();
  reihen.forEach(reihe => reihe.forEach(t => {
    const m = wpTagModell(plan, maId, t.ds, baustellen);
    if (m.typ === 'baustelle' && m.bsId != null && !gesehen.has(String(m.bsId))) {
      gesehen.set(String(m.bsId), { name: m.titel, farbe: m.farbe });
    }
    if (m.typ === 'abwesenheit' && !gesehen.has('abwesenheit')) {
      gesehen.set('abwesenheit', { name: 'Ferien / Abwesenheit', farbe: m.farbe });
    }
  }));
  return [...gesehen.values()];
}

// Browser-Bindung: HTML für die Zwei-Wochen-Ansicht. Nutzt escapeHtml aus monteur.html.
function wpRasterHtml(reihen, maId, plan, baustellen, auswahlDs) {
  const kopf = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  return reihen.map(reihe => {
    const zellen = reihe.map((t, i) => {
      const m = wpTagModell(plan, maId, t.ds, baustellen);
      const klassen = ['wp-cell'];
      if (t.heute) klassen.push('today');
      if (t.wochenende) klassen.push('wochenende');
      if (t.ds === auswahlDs) klassen.push('wp-auswahl');
      const icon = m.typ === 'abwesenheit' ? '🌴' : '';
      const balken = m.farbe ? `<span class="wp-bar" style="background:${m.farbe}"></span>` : '<span class="wp-bar"></span>';
      const tagTitel = `${kopf[i]} ${String(t.d.getDate()).padStart(2, '0')}.${String(t.d.getMonth() + 1).padStart(2, '0')}`;
      return `<button type="button" class="${klassen.join(' ')}" aria-label="${escapeHtml(tagTitel)}: ${escapeHtml(m.titel)}${m.provisorisch ? ' (provisorisch)' : ''}" onclick="wpTagDetail('${t.ds}')">
        <span class="wp-cell-kopf">${kopf[i]}<br>${String(t.d.getDate()).padStart(2, '0')}.</span>
        <span class="wp-cell-icon">${icon}</span>${balken}
      </button>`;
    }).join('');
    return `<div class="wp-reihe">${zellen}</div>`;
  }).join('');
}

// Telefonnummer als anklickbarer tel:-Link. Ohne Ziffern kein Link.
function wpTelHtml(telefon) {
  const roh = String(telefon || '').trim();
  const ziffern = roh.replace(/[^+d]/g, '');
  if (ziffern.replace(/D/g, '').length < 6) return escapeHtml(roh);
  return '<a href="tel:' + escapeHtml(ziffern) + '">' + escapeHtml(roh) + '</a>';
}

// Ansprechpartner der Baustelle: Name, Rolle und (nur wenn freigegeben) anklickbare Telefonnummer.
function wpAnsprechpartnerHtml(liste) {
  if (!liste || !liste.length) return '<div class="wp-detail-zeile" style="color:var(--muted)">Kein Ansprechpartner hinterlegt</div>';
  return liste.map(c => '<div class="wp-detail-zeile">👤 ' + escapeHtml(c.name || 'Ansprechpartner') + (c.rolle ? ' <span style="color:var(--muted)">(' + escapeHtml(c.rolle) + ')</span>' : '') +
    (c.telefon ? ' · ' + wpTelHtml(c.telefon) : '') + '</div>').join('');
}

function wpLegendeHtml(legende) {
  if (!legende.length) return '<span style="color:var(--muted);font-size:12px">Keine Baustellen in diesen zwei Wochen.</span>';
  return legende.map(l => `<span class="wp-legende-item"><span class="wp-legende-chip" style="background:${l.farbe}"></span>${escapeHtml(l.name)}</span>`).join('');
}
