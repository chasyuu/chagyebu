import worker, { hdParseOdometers } from '../push-server/worker.js';
import assert from 'node:assert';
const store={}; const env={HD_CLIENT_ID:'cid',HD_CLIENT_SECRET:'sec',HD_STAGE:'dev',ALLOWED_ORIGIN:'*',VAPID_PUBLIC_KEY:'x',
  SUBS:{get:async(k,t)=>store[k]?(t==='json'?JSON.parse(store[k]):store[k]):null,put:async(k,v)=>{store[k]=v},delete:async k=>{delete store[k]}}};
const calls=[]; let tokenN=0;
globalThis.fetch=async(u,o={})=>{u=String(u);calls.push(u);
  if(u.endsWith('/api/v1/user/oauth2/token')){const b=new URLSearchParams(o.body);assert.equal(o.headers.Authorization,'Basic '+btoa('cid:sec'));
    if(b.get('grant_type')==='authorization_code'){assert.equal(b.get('code'),'CODE1');return new Response(JSON.stringify({access_token:'AT'+(++tokenN),refresh_token:'RT1',expires_in:1}))}
    if(b.get('grant_type')==='refresh_token'){assert.equal(b.get('refresh_token'),'RT1');return new Response(JSON.stringify({access_token:'AT'+(++tokenN),expires_in:7200}))}
    return new Response('{}')}
  if(u==='https://dev.kr-ccapi.hyundai.com/api/v1/car/profile/carlist')return new Response(JSON.stringify({cars:[{carId:'CAR9',carSellname:'팰리세이드',carNickname:'우리집 팰리',carType:'GN'}]}));
  if(u==='https://dev.kr-ccapi.hyundai.com/api/v1/car/status/CAR9/odometer'){assert(o.headers.Authorization.startsWith('Bearer AT'));return new Response(JSON.stringify({odometers:[{date:'20261206',value:51900,unit:1},{date:'20261207',value:51942,unit:1}]}))}
  return new Response('nf',{status:404})};
const W='https://srv.workers.dev';
let r=await worker.fetch(new Request(W+'/hd/login?id=user12345678&return='+encodeURIComponent('https://me.github.io/chagyebu/#garage')),env);
assert.equal(r.status,302); const loc=new URL(r.headers.get('location'));
assert.equal(loc.origin+loc.pathname,'https://prd.kr-ccapi.hyundai.com/api/v1/user/oauth2/authorize');
assert.equal(loc.searchParams.get('redirect_uri'),W+'/hd/callback'); const st=loc.searchParams.get('state');
r=await worker.fetch(new Request(W+'/hd/callback?code=CODE1&state='+st),env);
assert.equal(r.headers.get('location'),'https://me.github.io/chagyebu/#hd-ok');
const post=(p,b)=>worker.fetch(new Request(W+p,{method:'POST',body:JSON.stringify(b)}),env).then(r=>r.json().then(j=>({s:r.status,j})));
let s=await post('/hd/status',{id:'user12345678'}); assert.equal(s.j.connected,true); assert.equal(s.j.carId,'CAR9');
await new Promise(r=>setTimeout(r,1100)); // access token expired -> refresh
let o=await post('/hd/odometer',{id:'user12345678'}); assert.deepEqual(o.j.odometers,[{date:'2026-12-06',km:51900},{date:'2026-12-07',km:51942}]);
assert(calls.some(c=>c.endsWith('/oauth2/token'))&&tokenN===2,'refreshed');
let o2=await post('/hd/odometer',{id:'user12345678'}); assert.equal(o2.j.cached,true);
// replayed state rejected, bad return rejected
r=await worker.fetch(new Request(W+'/hd/callback?code=CODE1&state='+st),env); assert.equal(r.status,400);
r=await worker.fetch(new Request(W+'/hd/login?id=user12345678&return=javascript:alert(1)'),env); assert.equal(r.status,400);
assert.deepEqual(hdParseOdometers({odometers:[{date:'20260101',value:1000,unit:3}]}),[{date:'2026-01-01',km:1609}]);
s=await post('/hd/disconnect',{id:'user12345678'}); assert.equal(s.j.connected,false); assert(!store['hd:user12345678']);
console.log('hd tests passed');

// ---- 차량 상태 · 경고등 · API 점검 · 경로 덮어쓰기 ----
{
  const { hdLamp, hdContract, hdPaths } = await import('../push-server/worker.js');
  assert.equal(hdLamp({status:true,timestamp:'x'}),true); assert.equal(hdLamp({lampStatus:'N'}),false); assert.equal(hdLamp({msgId:'a'}),null);
  assert.deepEqual(hdContract({joinDate:'20250101',freeEndDate:'20300101'}),{joined:'2025-01-01',freeEnd:'2030-01-01'});
  assert.equal(hdPaths({HD_PATHS:'{"contract":"/x/{carId}","bogus":"/y","dte":"nope"}'}).contract,'/x/{carId}');
  assert.equal(hdPaths({HD_PATHS:'bad'}).dte,'/api/v1/car/status/{carId}/dte');
  const st={}; const env2={...env,SUBS:{get:async(k,t)=>st[k]?(t==='json'?JSON.parse(st[k]):st[k]):null,put:async(k,v)=>{st[k]=v},delete:async k=>{delete st[k]}}};
  st['hd:user22222222']=JSON.stringify({access:'AT',refresh:'RT1',exp:Date.now()+3600e3,carId:'CAR9',cars:[{carId:'CAR9',type:'GN'}]});
  globalThis.fetch=async(u)=>{u=String(u);const D='https://dev.kr-ccapi.hyundai.com';
    if(u===D+'/api/v1/car/status/CAR9/dte')return new Response(JSON.stringify({value:612,unit:1}));
    if(u===D+'/api/v1/car/profile/CAR9/contract')return new Response(JSON.stringify({errCode:'5006',errMsg:'no permission'}),{status:403});
    if(u.includes('/warning/CAR9/engineOil'))return new Response(JSON.stringify({status:true}));
    if(u.includes('/warning/CAR9/'))return new Response(JSON.stringify({status:false}));
    if(u===D+'/api/v1/car/profile/carlist')return new Response(JSON.stringify({cars:[]}));
    if(u===D+'/api/v1/car/status/CAR9/odometer')return new Response(JSON.stringify({errCode:'5005'}),{status:400});
    return new Response('{}',{status:404})};
  const post2=(p,b)=>worker.fetch(new Request(W+p,{method:'POST',body:JSON.stringify(b)}),env2).then(r=>r.json().then(j=>({s:r.status,j})));
  let v=await post2('/hd/vehicle',{id:'user22222222'});
  assert.equal(v.j.dte,612); assert.equal(v.j.warnings.engineOil,true); assert.equal(v.j.warnings.washerFluid,false); assert.equal(v.j.errors.contract,'5006');
  let c=await post2('/hd/check',{id:'user22222222'});
  const by=Object.fromEntries(c.j.results.map(r=>[r.key,r])); assert.equal(by.carlist.ok,true); assert.equal(by.odometer.code,'5005'); assert.equal(by.contract.code,'5006'); assert.equal(by.dte.ok,true);
  let o=await post2('/hd/odometer',{id:'user22222222',force:true}); assert.equal(o.s,502); assert.equal(o.j.code,'5005');
  console.log('hd vehicle/check tests passed');
}
