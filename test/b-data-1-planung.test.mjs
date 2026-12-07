// B-DATA-1: Planungsänderungen gehen nicht stillschweigend verloren. Geprüft wird der echte Code aus index.html
// (planungSpeichernVorab, officeBestandTransaktion, syncMergeSpeichern) gegen einen Worker-Stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('// Begründungen des Planungsservers');
const end = html.indexOf('\nfunction save(opts) {', start);
// Hilfsfunktionen des Planungswegs stehen im Dokument nach save(): gezielt herauslösen.
function funktion(name) {
  const m = new RegExp('\\n(async )?function ' + name + '\\(').exec(html);
  if (!m) throw new Error('Funktion nicht gefunden: ' + name);
  const j = html.indexOf('\n}\n', m.index);
  return html.slice(m.index, j + 3);
}
const konstante = name => { const m = new RegExp('\\nconst ' + name + ' = [^\\n]*;').exec(html); if (!m) throw new Error(name); return m[0]; };
const quelle = html.slice(start, end) + [
  konstante('PLAN_WARTESCHLANGE_KEY'), funktion('planAusstehendSichern'), funktion('planDifferenz'),
  funktion('planDifferenzAnwenden'), funktion('planWarteschlangeSetzen'), funktion('planWarteschlangeLeeren'),
].join('\n');
const copy = x => JSON.parse(JSON.stringify(x === undefined ? null : x));

function baue({ state, syncBase, apply, bestand }) {
  const posts = [], applies = [], toasts = [], store = {};
  const ctx = vm.createContext({
    console,
    state,
    syncBase,
    bzSession: { token: 't' },
    AUSSTEHENDE_PLAN_KEY: 'lagertool_ausstehende_plan',
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    crypto: { getRandomValues: a => { for (let i = 0; i < a.length; i++) a[i] = i + 1; return a; } },
    syncKanon: x => JSON.stringify(x === undefined ? null : x),
    syncKopie: copy,
    stripLargeData: copy,
    lagertoolSitzungMaId: 'o1',
    syncMergeStand: (_b, lokal) => ({ merged: lokal, konflikte: [] }),
    toast: (t, m, i) => toasts.push({ t, m, i }),
    bzCall: async (methode, pfad, body) => {
      if (pfad === '/app/admin/planning/apply') { applies.push(copy(body)); return apply(body); }
      if (pfad === '/app/office/bestand') { if (methode === 'POST') posts.push(copy(body)); return bestand(body, methode); }
      throw new Error('unerwarteter Pfad ' + pfad);
    },
  });
  vm.runInContext(quelle, ctx);
  return { ctx, posts, applies, toasts, store };
}

const okStand = { ok: true, stand: { _ts: 6, todos: [] } };

test('abgelehnter Planeinsatz: kein Erfolg, sichtbare Meldung, Serverstand übernommen', async () => {
  const state = { _ts: 5, todos: [], plan: { '2026-11-30': { x: { maId: 'm1' } } } };
  const { ctx, posts, toasts, store } = baue({
    state, syncBase: { _ts: 5, todos: [], plan: {} },
    apply: () => ({ results: [{ status: 'rejected', grund: 'exists_on_server' }], planTage: { '2026-11-30': { x: { maId: 'm2' } } } }),
    bestand: () => okStand,
  });
  const r = await ctx.officeBestandTransaktion(false);
  assert.equal(r.ok, false);
  assert.equal(r.grund, 'planung_abgelehnt');
  assert.equal(r.abgelehnt.length, 1);
  assert.equal(r.abgelehnt[0].date, '2026-11-30');
  assert.ok(toasts.some(t => t.i === '⚠️' && /NICHT übernommen/.test(t.t)), 'Warnung muss angezeigt werden');
  // Bestand wird weiterhin gespeichert (unabhängig vom Plan), aber nie als Gesamterfolg gemeldet.
  assert.equal(posts.length, 1);
  assert.deepEqual(state.plan['2026-11-30'].x, { maId: 'm2' }, 'Serverwert gilt im Browser');
  assert.match(store['lagertool_ausstehende_plan'], /m1/, 'abgelehnter Wert bleibt gesichert');
});

test('Gesamtanfrage fehlgeschlagen (z. B. client_veraltet): Planänderung bleibt in der Warteschlange, Bestand wird nicht geschrieben', async () => {
  const state = { _ts: 5, todos: [], plan: { '2026-11-30': { x: { maId: 'm1' } } } };
  const { ctx, posts, store } = baue({
    state, syncBase: { _ts: 5, todos: [], plan: {} },
    apply: () => { throw Object.assign(new Error('veraltet'), { code: 'client_veraltet' }); },
    bestand: () => okStand,
  });
  const r = await ctx.officeBestandTransaktion(false);
  assert.equal(r.ok, false);
  assert.equal(r.grund, 'planung_nicht_gesendet');
  assert.equal(posts.length, 0);
  assert.ok(store['lagertool_planung_warteschlange'], 'Warteschlange muss den Entwurf sichern');
});

test('fehlender plan-Schlüssel im Serverstand: lokale Planeinträge werden gesendet, nicht verworfen', async () => {
  const state = { _ts: 5, todos: [], plan: { '2026-11-30': { x: { maId: 'm1' } } } };
  const { ctx, applies, posts } = baue({
    state, syncBase: { _ts: 5, todos: [] }, // kein plan-Feld: der Server hat noch keinen Einsatz
    apply: body => ({ results: body.changes.map(() => ({ status: 'applied' })), planTage: { '2026-11-30': { x: { maId: 'm1' } } } }),
    bestand: () => okStand,
  });
  const r = await ctx.officeBestandTransaktion(false);
  assert.equal(r.ok, true);
  assert.equal(applies.length, 1);
  assert.equal(applies[0].changes.length, 1);
  assert.equal(applies[0].changes[0].key, 'x');
  assert.equal(posts.length, 1);
});

test('ohne geladenen Planstand mit lokalen Planänderungen: ehrlicher Fehler statt Erfolg', async () => {
  const state = { _ts: 5, todos: [], plan: { '2026-11-30': { x: { maId: 'm1' } } } };
  const { ctx, applies, posts } = baue({
    state, syncBase: null,
    apply: () => ({ results: [], planTage: {} }),
    bestand: () => okStand,
  });
  const r = await ctx.officeBestandTransaktion(false);
  assert.equal(r.ok, false);
  assert.equal(r.grund, 'planstand_unbekannt');
  assert.equal(applies.length, 0);
  assert.equal(posts.length, 0);
});

test('vollständige Übernahme: Plan wird angewendet, Erfolg wird gemeldet, Bestand ohne Plan', async () => {
  const state = { _ts: 5, todos: [], plan: { '2026-11-30': { x: { maId: 'm1' } } } };
  const { ctx, posts, toasts } = baue({
    state, syncBase: { _ts: 5, todos: [], plan: {} },
    apply: body => ({ results: body.changes.map(() => ({ status: 'applied' })), planTage: { '2026-11-30': { x: { maId: 'm1' } } } }),
    bestand: () => okStand,
  });
  const r = await ctx.officeBestandTransaktion(true);
  assert.equal(r.ok, true);
  assert.equal(r.verified, true);
  assert.equal(posts[0].neu.plan, undefined);
  assert.equal(toasts.filter(t => t.i === '⚠️').length, 0);
});

test('Versionskonflikt beim Bestand: begrenzt auf drei Versuche, Planung nicht erneut gesendet', async () => {
  const state = { _ts: 5, todos: [], plan: {} };
  let versuche = 0;
  const { ctx, applies } = baue({
    state, syncBase: { _ts: 5, todos: [], plan: {} },
    apply: () => ({ results: [], planTage: {} }),
    bestand: () => { versuche++; throw Object.assign(new Error('version_conflict'), { code: 'version_conflict', aktuell: { _ts: 9, todos: [], plan: {} } }); },
  });
  const r = await ctx.officeBestandTransaktion(false);
  assert.equal(r.ok, false);
  assert.equal(versuche, 3);
  assert.equal(applies.length, 0, 'Planung darf bei Bestandskonflikt nicht wiederholt werden');
});
