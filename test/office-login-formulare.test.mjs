import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../office-pilot.html',import.meta.url),'utf8');
const start=html.indexOf('async function bzAnmelden('),end=html.indexOf('async function bzLaden(',start);
function load(fields){
 const posts=[];
 const doc={getElementById:id=>fields[id]!==undefined?{value:fields[id]}:null};
 const ctx=vm.createContext({document:doc,bzSession:null,bzMeldung:null,posts,
  bzCall:async(m,p,b)=>{posts.push({m,p,b});return {officeSession:'token-synthetisch'};},
  bzLaden:async()=>{},showPage(id){ctx.seiten.push(id);},seiten:[],bzPinWechsel(){},bzAbmelden(){},bzRenderRapporte(){},window:{}});
 vm.runInContext(html.slice(start,end),ctx);
 return ctx;
}
test('Rapport-Formular liest nur die Rapport-Felder',async()=>{
 const ctx=load({'bz-rapport-login-name':'Test Office','bz-rapport-login-pin':'7412','bz-wp-login-name':'','bz-wp-login-pin':''});
 await vm.runInContext("bzAnmelden('rapporte')",ctx);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.posts.map(p=>p.b))),[{name:'Test Office',pin:'7412'}]);
 assert.equal(ctx.posts[0].p,'/app/office/anmelden');
});
test('Wochenplan-Formular liest nur die Wochenplan-Felder',async()=>{
 const ctx=load({'bz-wp-login-name':'Test Office','bz-wp-login-pin':'7412','bz-rapport-login-name':'','bz-rapport-login-pin':''});
 await vm.runInContext('bzAnmelden()',ctx);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.posts.map(p=>p.b))),[{name:'Test Office',pin:'7412'}]);
});
test('Rapport-Anmeldung übernimmt keine Werte aus dem Wochenplan-Formular',async()=>{
 const ctx=load({'bz-rapport-login-name':'','bz-rapport-login-pin':'','bz-wp-login-name':'Test Office','bz-wp-login-pin':'7412'});
 await vm.runInContext("bzAnmelden('rapporte')",ctx);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.posts.map(p=>p.b))),[{name:'',pin:''}]);
});
test('Rapport-Anmeldung bleibt auf der Anfragen-Seite (Rapporte-Karte)',async()=>{
 const ctx=load({'bz-rapport-login-name':'Test Office','bz-rapport-login-pin':'7412'});
 await vm.runInContext("bzAnmelden('rapporte')",ctx);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.seiten)),['anfragen']);
});
test('Wochenplan-Anmeldung wechselt zur Wochenplanung',async()=>{
 const ctx=load({'bz-wp-login-name':'Test Office','bz-wp-login-pin':'7412'});
 await vm.runInContext('bzAnmelden()',ctx);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.seiten)),['wochenplan']);
});
