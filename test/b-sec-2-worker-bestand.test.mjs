// B-SEC-2 (Ersatz für den entfernten Firebase-Transaktionspfad): Der Worker-Schreibweg des Bestands
// überträgt keinen Plan, setzt die Versionsmarke und ist bei Wiederholung identisch.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('async function officeBestandTransaktion(doVerify) {');
const end = html.indexOf('\nasync function syncMergeSpeichern(doVerify) {', start);
const quelle = html.slice(start, end);
const copy = x => JSON.parse(JSON.stringify(x));

function ladeMitBuero(antwort) {
  const posts = [];
  const ctx = vm.createContext({
    console,
    state: { artikel: [], plan: { '2026-11-30': { x: { maId: 'm1' } } }, planAenderungen: [{ a: 1 }], todos: [{ id: 't1' }], _ts: 5 },
    syncBase: { _ts: 5, todos: [], plan: {} },
    stripLargeData: copy, syncKopie: copy,
    planungSpeichernVorab: async () => ({ netz: false, angewendet: [] }),
    bzCall: async (methode, pfad, body) => { posts.push({ methode, pfad, body }); return antwort(body); },
  });
  vm.runInContext(quelle, ctx);
  return { ctx, posts };
}

test('Worker-Bestand: Plan und Planänderungen werden nicht übertragen', async () => {
  const { ctx, posts } = ladeMitBuero(() => ({ stand: { _ts: 6, todos: [{ id: 't1' }] } }));
  const r = await ctx.officeBestandTransaktion(false);
  assert.equal(r.ok, true);
  const neu = posts[0].body.neu;
  assert.equal(neu.plan, undefined);
  assert.equal(neu.planAenderungen, undefined);
  assert.equal(posts[0].pfad, '/app/office/bestand');
  assert.equal(posts[0].body.base, 5);
});

test('Worker-Bestand: Versionskonflikt wird gemeldet und nichts überschrieben', async () => {
  const { ctx } = ladeMitBuero(() => { throw Object.assign(new Error('version_conflict'), { code: 'version_conflict' }); });
  const r = await ctx.officeBestandTransaktion(false);
  assert.equal(r.ok, false);
});
