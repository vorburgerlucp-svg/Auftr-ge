import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
test('existing weekly planner journals changed dates with office ID only when vacation workflow is present',()=>{
 const source=html.match(/\/\/ BEGIN VACATION PLAN AUDIT\r?\n([\s\S]*?)\/\/ END VACATION PLAN AUDIT/);assert.ok(source);
 const ctx=vm.createContext({});vm.runInContext(source[1],ctx);
 const before={'2026-11-30':{x:{maId:'m1',bsId:'a'}}};
 const state={ferienAntraege:[{id:'ferien_a'}],plan:{'2026-11-30':{}}};
 ctx.vacationPlanAudit(state,before,'o1','2026-10-29T10:00:00Z');
 assert.equal(state.planAenderungen.length,1);assert.equal(state.planAenderungen[0].by,'o1');assert.equal(state.planAenderungen[0].changes[0].date,'2026-11-30');assert.equal(state.planAenderungen[0].changes[0].before.x.bsId,'a');
 ctx.vacationPlanAudit(state,state.plan,'o1','now');assert.equal(state.planAenderungen.length,1);
 const off={plan:{}};ctx.vacationPlanAudit(off,before,'o1','now');assert.equal(off.planAenderungen,undefined);
});
// Historischer Test: Er lief über die Firebase-Root-Transaktion (dbRef.transaction), die in B-SEC-2 entfernt wurde.
// Angepasst auf den vorgesehenen Worker-Schreibweg POST /app/office/bestand. Fachliche Aussagen bleiben erhalten:
//   alt: Transaktion schreibt den Serverplan unverändert       -> neu: Plan ist nicht Teil des Bestandsschreibens (neu.plan undefined)
//   alt: lokale Planänderungen fließen nicht hinein            -> neu: unverändert; Planänderungen laufen über planungSpeichernVorab
//   alt: zwei Versuche ergeben identische Daten (kein Doppel)  -> neu: zwei Schreibvorgänge mit identischem Körper
//   alt: lokaler Schnappschuss bleibt unverändert              -> neu: unverändert
test('repeated office stock write never mutates captured local snapshot or duplicates an uncommitted planning journal',async()=>{
 const audit=html.match(/\/\/ BEGIN VACATION PLAN AUDIT\r?\n([\s\S]*?)\/\/ END VACATION PLAN AUDIT/)[1];
 const source=html.slice(html.indexOf('async function officeBestandTransaktion(doVerify) {'),html.indexOf('\nfunction save(opts) {'));
 const remote={ferienAntraege:[{id:'f1'}],plan:{'2026-11-30':{x:{maId:'m1',bsId:'s'}}},_ts:1};
 const local=structuredClone(remote);local.plan['2026-11-30']={};const requests=[];
 const copy=x=>JSON.parse(JSON.stringify(x));
 // Zeitstempel (_ts = Date.now()) festhalten: beide Versuche sollen denselben Stand ergeben, nicht von der Uhr abhängen.
 const FIXED_NOW=1796582638919;
 class FixedDate extends Date{static now(){return FIXED_NOW;}}
 const ctx=vm.createContext({Date:FixedDate,state:local,syncBase:copy(remote),bzSession:{token:'t'},currentLoginUser:{id:'o1'},stripLargeData:copy,syncKopie:copy,
  syncKanon:x=>JSON.stringify(x),syncMergeStand:(_,l)=>({merged:l,konflikte:[],geaendert:true}),syncStandUebernehmen(){},renderAll(){},console,PLAN_GRUND_TEXT:{},
  planungSpeichernVorab:async()=>({ok:true,angewendet:[],abgelehnt:[]}),
  bzCall:async(methode,pfad,body)=>{ requests.push({methode,pfad,body:copy(body)}); return {ok:true,stand:copy(remote)}; }
 });
 vm.runInContext(audit+'\n'+source,ctx);
 await ctx.syncMergeSpeichern(false);
 await ctx.syncMergeSpeichern(false);
 assert.equal(requests.length,2);
 assert.ok(requests.every(r=>r.pfad==='/app/office/bestand'&&r.methode==='POST'));
 assert.equal(requests[0].body.neu.plan,undefined);
 assert.equal(requests[0].body.neu.planAenderungen,undefined);
 assert.deepEqual(requests[1],requests[0]);
 assert.deepEqual(remote.plan,{'2026-11-30':{x:{maId:'m1',bsId:'s'}}});
 assert.equal(local.planAenderungen,undefined);
 assert.deepEqual(local.plan['2026-11-30'],{});
});
