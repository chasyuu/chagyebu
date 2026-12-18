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

// ---- 매일 밤 서버 수집(hdDaily) · 날짜별 보관함 ----
{
  const { hdDaily, hdMergeHist, hdHistRows, HD_HIST_DAYS } = await import('../push-server/worker.js');
  // 보관함은 날짜별로 합치고 오래된 것부터 잘라요
  const r0 = hdMergeHist({ hist: { '2026-01-01': 100 } }, [{ date: '2026-01-02', km: 150 }, { date: 'bad', km: 1 }, { date: '2026-01-03', km: 0 }]);
  assert.deepEqual(hdHistRows(r0), [{ date: '2026-01-01', km: 100 }, { date: '2026-01-02', km: 150 }]);
  const hist = {}; for (let i = 0; i < HD_HIST_DAYS + 10; i++) { const d = new Date(Date.UTC(2025, 0, 1 + i)); hist[d.toISOString().slice(0, 10)] = 1000 + i; }
  const r1 = hdMergeHist({ hist }, []); const ks = Object.keys(r1.hist).sort();
  assert.equal(ks.length, HD_HIST_DAYS); assert.equal(ks[0], '2025-01-11');

  const st = {};
  const kv = { get: async (k, t) => st[k] ? (t === 'json' ? JSON.parse(st[k]) : st[k]) : null, put: async (k, v) => { st[k] = v }, delete: async (k) => { delete st[k] },
    list: async ({ prefix, cursor }) => { const all = Object.keys(st).filter((k) => k.startsWith(prefix)).sort(); const i = cursor ? +cursor : 0; const keys = all.slice(i, i + 2).map((name) => ({ name })); return { keys, list_complete: i + 2 >= all.length, cursor: String(i + 2) }; } };
  const env3 = { ...env, SUBS: kv };
  const fresh = () => ({ access: 'AT', refresh: 'RT1', exp: Date.now() + 3600e3, carId: 'CAR9', cars: [{ carId: 'CAR9' }] });
  st['hd:userAAAAAAAA'] = JSON.stringify({ ...fresh(), hist: { '2026-12-10': 69000 } });
  st['hd:userBBBBBBBB'] = JSON.stringify(fresh());
  st['hd:userCCCCCCCC'] = JSON.stringify({ ...fresh(), carId: null }); // 차를 아직 안 고른 사람은 건너뜀
  st['hd:userDDDDDDDD'] = JSON.stringify({ ...fresh(), carId: 'CARX' }); // 현대 서버 오류
  st['subs'] = '{}';
  let n = 0; let km = 69340;
  globalThis.fetch = async (u) => { u = String(u); const D = 'https://dev.kr-ccapi.hyundai.com';
    if (u === D + '/api/v1/car/status/CAR9/odometer') { n++; return new Response(JSON.stringify({ odometers: [{ date: '20261216', value: km, unit: 1, timestamp: '20261216183000' }] })); }
    if (u === D + '/api/v1/car/status/CARX/odometer') { n++; return new Response(JSON.stringify({ errCode: '5041' }), { status: 504 }); }
    return new Response('{}', { status: 404 }); };
  const KST = (hm) => new Date(`2026-12-16T${hm}:00+09:00`);
  assert.deepEqual(await hdDaily(env3, KST('23:49')), []); assert.equal(n, 0); // 23:50 전에는 안 함
  let d = await hdDaily(env3, KST('23:50'));
  assert.deepEqual(d.sort(), ['hd:userAAAAAAAA', 'hd:userBBBBBBBB']); assert.equal(n, 3);
  const A = JSON.parse(st['hd:userAAAAAAAA']);
  assert.deepEqual(A.hist, { '2026-12-10': 69000, '2026-12-16': 69340 }); assert.equal(A.daily, '2026-12-16');
  assert.equal(JSON.parse(st['hd:userDDDDDDDD']).dailyErr.code, '5041');
  d = await hdDaily(env3, KST('23:51')); // 받은 사람은 다시 안 부르고, 오류 난 사람만 다시 시도
  assert.deepEqual(d, []); assert.equal(n, 4);
  assert.deepEqual(await hdDaily({ ...env3, HD_CLIENT_ID: '' }, KST('23:55')), []); // 블루링크 설정 없으면 아무것도 안 함
  // 앱이 이틀 뒤에 열어도 보관한 날짜가 모두 와요
  km = 69410;
  const post3 = (p, b) => worker.fetch(new Request(W + p, { method: 'POST', body: JSON.stringify(b) }), env3).then((r) => r.json().then((j) => ({ s: r.status, j })));
  let o = await post3('/hd/odometer', { id: 'userAAAAAAAA', force: true });
  assert.deepEqual(o.j.odometers, [{ date: '2026-12-10', km: 69000 }, { date: '2026-12-16', km: 69410 }]);
  o = await post3('/hd/odometer', { id: 'userAAAAAAAA' }); assert.equal(o.j.cached, true); assert.equal(o.j.odometers.length, 2);
  // 예약 실행(scheduled)에서 푸시 알림과 같이 돌아가요
  const waits = []; await worker.scheduled({ scheduledTime: KST('23:52').getTime() }, env3, { waitUntil: (p) => waits.push(p) }); await Promise.all(waits);
  console.log('hd daily tests passed');
}

// ---- 개인정보 제3자 제공 동의(/hd/agree → /hd/agreed) · 해지 알림(/hd/revoked) ----
{
  const st={}; const env3={...env,SUBS:{get:async(k,t)=>st[k]?(t==='json'?JSON.parse(st[k]):st[k]):null,put:async(k,v)=>{st[k]=v},delete:async k=>{delete st[k]},list:async({prefix})=>({keys:Object.keys(st).filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})}};
  st['hd:user33333333']=JSON.stringify({access:'AT"<x',refresh:'RT1',exp:Date.now()+3600e3,carId:'CAR9',cars:[{carId:'CAR9'}],cache:{at:Date.now(),rows:[]}});
  const RET='https://me.github.io/chagyebu/';
  let r=await worker.fetch(new Request(W+'/hd/agree?id=user33333333&return='+encodeURIComponent(RET)),env3);
  assert.equal(r.status,200); const html=await r.text();
  assert(html.includes('action="https://dev.kr-ccapi.hyundai.com/api/v1/car-service/terms/agreement"'));
  assert(html.includes('name="token" value="Bearer AT&#34;&#60;x"'),'token escaped');
  const ast=html.match(/name="state" value="([^"]+)"/)[1];
  assert(st['hdagree:'+ast]);
  r=await worker.fetch(new Request(W+'/hd/agreed?userId=U77&state='+ast),env3);
  assert.equal(r.headers.get('location'),RET+'#hd-agreed');
  let rec=JSON.parse(st['hd:user33333333']); assert.equal(rec.agreed.userId,'U77'); assert(!rec.cache,'cache cleared'); assert(!st['hdagree:'+ast]);
  r=await worker.fetch(new Request(W+'/hd/agreed?userId=U77&state='+ast),env3); assert.equal(r.status,400,'replay');
  // 오류로 돌아오면 코드만 붙여서 앱으로
  r=await worker.fetch(new Request(W+'/hd/agree?id=user33333333&return='+encodeURIComponent(RET)),env3);
  const ast2=(await r.text()).match(/name="state" value="([^"]+)"/)[1];
  r=await worker.fetch(new Request(W+'/hd/agreed?errCode=4046&errMsg=No&state='+ast2),env3);
  assert.equal(r.headers.get('location'),RET+'#hd-agreeerr-4046');
  // 연결 안 된 id · 이상한 돌아갈 주소
  r=await worker.fetch(new Request(W+'/hd/agree?id=nobody0000&return='+encodeURIComponent(RET)),env3); assert.equal(r.headers.get('location'),RET+'#hd-error');
  r=await worker.fetch(new Request(W+'/hd/agree?id=user33333333&return=javascript:alert(1)'),env3); assert.equal(r.status,400);
  // status 에 동의 여부
  let s3=await worker.fetch(new Request(W+'/hd/status',{method:'POST',body:JSON.stringify({id:'user33333333'})}),env3).then(r=>r.json()); assert.equal(s3.agreed,true);
  // 현대 해지 알림
  r=await worker.fetch(new Request(W+'/hd/revoked',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:'U77',type:'AGREEMENT_WITHDRAW'})}),env3);
  assert.equal(r.status,200); rec=JSON.parse(st['hd:user33333333']); assert(!rec.agreed); assert.equal(rec.revoked.type,'AGREEMENT_WITHDRAW');
  r=await worker.fetch(new Request(W+'/hd/revoked',{method:'POST',body:'garbage'}),env3); assert.equal(r.status,200);
  console.log('hd agree tests passed');
}

// ---- 로그인 유지: 접근 토큰 1시간 · 갱신 토큰 90일(현대 규격서). 앱을 다시 열 때 로그인이 풀리면 안 돼요 ----
{
  const { hdExpAt, hdSave } = await import('../push-server/worker.js');
  const st={}; const env4={...env,SUBS:{get:async(k,t)=>st[k]?(t==='json'?JSON.parse(st[k]):st[k]):null,put:async(k,v)=>{st[k]=v},delete:async k=>{delete st[k]}}};
  const D='https://dev.kr-ccapi.hyundai.com';
  let live='', refreshN=0, refreshMode='ok';
  globalThis.fetch=async(u,o={})=>{u=String(u);
    if(u.endsWith('/oauth2/token')){const b=new URLSearchParams(o.body);assert.equal(b.get('grant_type'),'refresh_token');assert.equal(b.get('refresh_token'),'RT9');assert.equal(b.get('redirect_uri'),W+'/hd/callback');refreshN++;
      await new Promise(r=>setTimeout(r,5));
      if(refreshMode==='rejected')return new Response(JSON.stringify({errCode:'4010',errMsg:'invalid refresh'}),{status:400});
      if(refreshMode==='down')return new Response('busy',{status:503});
      live='NEW'+refreshN;return new Response(JSON.stringify({access_token:live,token_type:'Bearer',expires_in:7200}))}
    const tok=(o.headers&&o.headers.Authorization||'').slice(7);
    if(tok!==live)return new Response(JSON.stringify({errCode:'4011',errMsg:'Invalid Access Token'}),{status:401});
    if(u.endsWith('/odometer'))return new Response(JSON.stringify({odometers:[{date:'20261216',value:69380,unit:1}]}));
    if(u.endsWith('/dte'))return new Response(JSON.stringify({value:412,unit:1}));
    return new Response(JSON.stringify({status:false}))};
  const post4=(p,b)=>worker.fetch(new Request(W+p,{method:'POST',body:JSON.stringify(b)}),env4).then(r=>r.json().then(j=>({s:r.status,j})));
  const put=(o)=>{st['hd:user44444444']=JSON.stringify({access:'OLD',refresh:'RT9',redirect:W+'/hd/callback',carId:'CAR9',cars:[{carId:'CAR9'}],...o})};
  // A. 우리 기록으로는 아직 유효한데 현대가 4011(만료) → 갱신해서 그대로 성공(전에는 '다시 로그인')
  put({exp:Date.now()+3000e3}); live='LIVE0';
  let o=await post4('/hd/odometer',{id:'user44444444',force:true});
  assert.equal(o.s,200,JSON.stringify(o.j)); assert.equal(o.j.odometers[0].km,69380); assert.equal(refreshN,1);
  let rec=JSON.parse(st['hd:user44444444']); assert.equal(rec.access,'NEW1'); assert.equal(rec.refresh,'RT9','갱신 토큰은 그대로 유지');
  assert(rec.exp<=Date.now()+3600e3,'expires_in 7200 이 와도 1시간 안에서 갱신');
  // B. 만료된 채로 차량 상태(경고등 등 여러 API 동시) → 갱신은 한 번만
  put({exp:0}); refreshN=0; live='x';
  let v=await post4('/hd/vehicle',{id:'user44444444',force:true}); assert.equal(v.s,200,JSON.stringify(v.j)); assert.equal(refreshN,1,'동시 호출이어도 갱신 1번'); assert.equal(v.j.dte,412);
  // C. 현대 서버가 잠깐 안 될 때(5xx) → 다시 로그인 아님, 갱신 토큰도 그대로
  put({exp:0}); refreshMode='down';
  o=await post4('/hd/odometer',{id:'user44444444',force:true}); assert.equal(o.s,502); assert.notEqual(o.j.error,'need-login');
  rec=JSON.parse(st['hd:user44444444']); assert.equal(rec.refresh,'RT9');
  // D. 갱신 토큰을 현대가 거절(90일 지남 등) → 그때만 다시 로그인
  refreshMode='rejected';
  o=await post4('/hd/odometer',{id:'user44444444',force:true}); assert.equal(o.s,401); assert.equal(o.j.error,'need-login');
  // E. 휴면 계정(4012)은 다시 로그인
  refreshMode='ok'; put({exp:Date.now()+3000e3,access:'L5'}); live='L5';
  globalThis.fetch=(f=>async(u,o)=>String(u).endsWith('/odometer')?new Response(JSON.stringify({errCode:'4012'}),{status:401}):f(u,o))(globalThis.fetch);
  o=await post4('/hd/odometer',{id:'user44444444',force:true}); assert.equal(o.j.error,'need-login');
  // F. 다른 요청이 더 새 토큰을 써 뒀으면 옛 토큰으로 덮어쓰지 않아요
  st['hd:user55555555']=JSON.stringify({access:'NEWER',refresh:'RT9',exp:9e15,tokAt:2000});
  await hdSave(env4,'hd:user55555555',{access:'OLDER',refresh:'RT9',exp:1,tokAt:1000,cache:{at:1,rows:[]}});
  rec=JSON.parse(st['hd:user55555555']); assert.equal(rec.access,'NEWER'); assert(rec.cache,'다른 값은 저장');
  assert(hdExpAt({expires_in:600})<=Date.now()+600e3);
  console.log('hd keep-login tests passed');
}
