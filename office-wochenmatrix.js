// Wochenmatrix der Büro-Planung (P2). Reine Funktionen: bauen aus den bestehenden Plandaten ein Raster
// Monteur × Tag. Schreibt nichts, ruft nichts auf. Eingabe ist derselbe Stand wie GET /app/admin/planning.
// Regeln:
//  - Eine Zelle zeigt alle Einsätze eines Monteurs an einem Tag. Mehr als eine Baustelle am selben Tag = Konflikt.
//  - Aufeinanderfolgende Tage mit gleicher Baustelle und gleichem Monteur sind ein mehrtägiger Einsatz (Segmente).
//  - Abwesenheiten (Ferien) kommen aus abwesenheiten[] und überschreiben nie einen Einsatz, sie werden zusätzlich markiert.
//  - Wochenende nur anzeigen, wenn mitWochenende = true.
//  - Keine Berechnung von Verfügbarkeit im Raster: freie Monteure sind Zeilen ohne Einsatz an dem Tag.
(function (global) {
  'use strict';
  const PALETTE = ['#2f7d5b', '#2b6cb0', '#b7791f', '#9b2c2c', '#6b46c1', '#2c7a7b', '#c05621', '#285e61', '#702459', '#3c366b'];
  const WOCHENTAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

  function isoAddDays(iso, n) {
    const d = new Date(iso + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  // Montag der Kalenderwoche, zu der das Datum gehört.
  function wochenbeginn(iso) {
    const d = new Date(iso + 'T12:00:00Z');
    const tag = (d.getUTCDay() + 6) % 7; // Mo = 0
    return isoAddDays(iso, -tag);
  }
  // ISO-Kalenderwoche (Montag als erster Tag).
  function kalenderwoche(iso) {
    const mo = wochenbeginn(iso);
    const donnerstag = isoAddDays(mo, 3);
    const jahr = Number(donnerstag.slice(0, 4));
    const jan4 = new Date(jahr + '-01-04T12:00:00Z');
    const kwMo = wochenbeginn(jan4.toISOString().slice(0, 10));
    const wochen = Math.round((Date.parse(mo + 'T12:00:00Z') - Date.parse(kwMo + 'T12:00:00Z')) / (7 * 86400000));
    return { jahr, kw: wochen + 1 };
  }
  // Stabile Farbe je Baustelle (gleiche ID = gleiche Farbe, unabhängig von der Reihenfolge der Daten).
  function farbeFuer(siteId) {
    let h = 0;
  for (const c of String(siteId)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  // Baustelle am nächsten Arbeitstag desselben Monteurs (richtung -1 oder +1). Wochenende ohne Eintrag wird übersprungen;
  // ein Werktag ohne Eintrag ist eine Lücke (null). Sucht höchstens drei Kalendertage weit.
  function nachbarBaustelle(belegung, maId, datum, richtung) {
    let d = datum;
    for (let i = 0; i < 3; i++) {
      d = isoAddDays(d, richtung);
      const bs = belegung.get(maId + '|' + d);
      if (bs !== undefined) return bs;
      const wd = new Date(d + 'T12:00:00Z').getUTCDay();
      if (wd !== 0 && wd !== 6) return null;
    }
    return null;
  }

  // Hauptfunktion. Gibt ein Raster zurück, das die Oberfläche nur noch darstellen muss.
  function baueWochenmatrix({ von, mitWochenende = false, monteure = [], baustellen = [], eintraege = [], abwesenheiten = [], standort = null, kontext = [] }) {
    const mo = wochenbeginn(von);
    const tageAnzahl = mitWochenende ? 7 : 5;
    const tage = Array.from({ length: tageAnzahl }, (_, i) => {
      const datum = isoAddDays(mo, i);
      return { datum, wochentag: WOCHENTAGE[i], kw: kalenderwoche(datum).kw };
    });
    const tagIndex = new Map(tage.map((t, i) => [t.datum, i]));
    const siteById = new Map(baustellen.map(s => [String(s.id), s]));
    const monteureGefiltert = monteure.filter(m => !standort || String(m.standort ?? '') === String(standort));
    const zeilen = new Map(monteureGefiltert.map(m => [String(m.id), { monteur: m, zellen: tage.map(t => ({ datum: t.datum, eintraege: [], abwesend: null, konflikt: false })) }]));
    for (const e of eintraege) {
      const zeile = zeilen.get(String(e.maId));
      const idx = tagIndex.get(e.datum);
      if (!zeile || idx === undefined) continue;
      const site = siteById.get(String(e.bsId));
      zeile.zellen[idx].eintraege.push({ bsId: String(e.bsId), name: site?.name ?? String(e.bsId), farbe: farbeFuer(e.bsId), status: e.status ?? null });
    }
    for (const a of abwesenheiten) {
      const zeile = zeilen.get(String(a.maId));
      if (!zeile) continue;
      for (const t of tage) if (t.datum >= a.von && t.datum <= a.bis) zeile.zellen[tagIndex.get(t.datum)].abwesend = a.typ || 'Abwesenheit';
    }
    // Belegung aller bekannten Tage: Woche plus Kontext über die KW-Grenze (Vortag/Folgetag außerhalb der Woche).
    const belegung = new Map();
    for (const e of [...eintraege, ...kontext]) {
      const k = String(e.maId) + '|' + e.datum;
      if (!belegung.has(k)) belegung.set(k, String(e.bsId));
    }
    let konflikte = 0;
    for (const [maId, z] of zeilen) {
      z.zellen.forEach((c) => {
        const verschieden = new Set(c.eintraege.map(x => x.bsId)).size;
        if (verschieden > 1) { c.konflikt = true; konflikte++; }
        c.status = c.konflikt ? 'konflikt' : c.abwesend ? 'abwesend' : c.eintraege.length ? 'belegt' : 'frei';
        // Segmentierung für mehrtägige Einsätze: gleiche Baustelle am vorherigen und nächsten Arbeitstag (auch über die KW-Grenze).
        const vorher = nachbarBaustelle(belegung, maId, c.datum, -1);
        const nachher = nachbarBaustelle(belegung, maId, c.datum, 1);
        const meine = c.eintraege.length === 1 ? c.eintraege[0].bsId : null;
        c.segment = !meine ? null : (vorher === meine && nachher === meine) ? 'mitte' : vorher === meine ? 'ende' : nachher === meine ? 'start' : 'einzel';
      });
    }
    const liste = [...zeilen.values()].sort((a, b) => String(a.monteur.name ?? '').localeCompare(String(b.monteur.name ?? ''), 'de'));
    return { kw: tage[0] ? kalenderwoche(tage[0].datum) : null, tage, zeilen: liste, konflikte };
  }

  global.wochenmatrix = { baueWochenmatrix, kalenderwoche, wochenbeginn, farbeFuer };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.wochenmatrix;
})(typeof window !== 'undefined' ? window : globalThis);
