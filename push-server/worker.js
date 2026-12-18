// 마이 차계부 알림 서버 (Cloudflare Workers)
// - 앱이 구독 정보와 알림 시간을 등록하면, 1분마다 도는 크론이 시간에 맞춰 웹 푸시를 보냅니다.
// - 그날 주행거리를 이미 입력했으면(done) 남은 알림은 보내지 않습니다.
// - 내용 없는 푸시(VAPID 인증만)를 보내고, 알림 문구는 앱의 서비스 워커가 표시합니다.
// - 블루링크를 연결한 차는 매일 밤 23:50(한국 시간)에 누적 km 를 받아 날짜별로 보관합니다(hdDaily).
//
// 필요한 설정 (wrangler.toml / secret)
//   SUBS               KV 네임스페이스 바인딩
//   VAPID_PUBLIC_KEY   공개키 (base64url) — vars
//   VAPID_PRIVATE_JWK  개인키 JWK(JSON 문자열) — secret
//   VAPID_SUBJECT      mailto:주소 또는 https 주소 — vars
//   ALLOWED_ORIGIN     앱 주소 (예: https://아이디.github.io) 또는 *

const KEY = 'subs';
const WINDOW_MIN = 10; // 크론이 늦게 돌아도 10분 안이면 보냄

const enc = new TextEncoder();
export const b64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function vapidHeader(endpoint, env, nowSec = Math.floor(Date.now() / 1000)) {
  const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d, ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
  const header = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: nowSec + 12 * 3600,
    sub: env.VAPID_SUBJECT || 'mailto:admin@example.com',
  })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}

// 반환: 'ok' | 'gone'(구독 만료 → 삭제) | 'error'
export async function sendPush(subscription, env) {
  try {
    const res = await fetch(subscription.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await vapidHeader(subscription.endpoint, env),
        TTL: '3600',
        Urgency: 'high',
        Topic: 'daily-odo',
        'Content-Length': '0',
      },
    });
    if (res.status === 404 || res.status === 410) return 'gone';
    if (!res.ok) {
      console.log('push failed', res.status, await res.text().catch(() => ''));
      return 'error';
    }
    return 'ok';
  } catch (e) {
    console.log('push error', String(e));
    return 'error';
  }
}

// 특정 시간대의 'YYYY-MM-DD'와 분 단위 시각(0~1439)
export function localNow(tz, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz || 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date).map((p) => [p.type, p.value])
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, min: +parts.hour * 60 + +parts.minute };
}
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };

// 지금 보내야 할 알림 시각(HH:MM) 또는 null
export function dueSlot(rec, now) {
  if (!rec || !Array.isArray(rec.times) || !rec.times.length) return null;
  if (rec.doneDate === now.day) return null;
  const due = rec.times
    .filter((t) => /^\d{2}:\d{2}$/.test(t))
    .filter((t) => toMin(t) <= now.min && now.min - toMin(t) < WINDOW_MIN)
    .sort();
  if (!due.length) return null;
  const slot = due[due.length - 1];
  return rec.lastSlot === `${now.day} ${slot}` ? null : slot;
}

async function load(env) { return (await env.SUBS.get(KEY, 'json')) || {}; }
async function save(env, all) { await env.SUBS.put(KEY, JSON.stringify(all)); }

export async function runCron(env, date = new Date()) {
  const all = await load(env);
  let changed = false;
  const sent = [];
  for (const [id, rec] of Object.entries(all)) {
    const now = localNow(rec.tz, date);
    const slot = dueSlot(rec, now);
    if (!slot) continue;
    const r = await sendPush(rec.subscription, env);
    if (r === 'gone') { delete all[id]; changed = true; continue; }
    if (r === 'ok') { rec.lastSlot = `${now.day} ${slot}`; changed = true; sent.push(id); }
  }
  if (changed) await save(env, all);
  return sent;
}

const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(id);

// ===================== 블루링크(현대 디벨로퍼스) 연동 =====================
// 필요한 설정: HD_CLIENT_ID (vars), HD_CLIENT_SECRET (secret), HD_STAGE = "dev" | "prd" (vars, 기본 dev)
// 현대 디벨로퍼스 콘솔 > 프로젝트 설정 > 계정 API Redirect URL 에 https://<이 서버 주소>/hd/callback 을 등록해야 해요.
export const HD_ACCOUNT = 'https://prd.kr-ccapi.hyundai.com';
const HD_DATA = { dev: 'https://dev.kr-ccapi.hyundai.com', prd: 'https://prd.kr-ccapi.hyundai.com' };
const HD_UNITS = { 0: 0.0003048, 1: 1, 2: 0.001, 3: 1.609344 }; // ft, km, m, mi → km
// 데이터 API 경로. 현대 디벨로퍼스 API 규격서와 다르면 GitHub Variable HD_PATHS(JSON)로 일부만 덮어쓸 수 있어요.
// carlist·odometer·dte 는 공개 예제로 확인된 경로, 나머지는 규격서 이름을 따른 기본값이에요(API 점검으로 확인).
export const HD_PATHS_DEFAULT = {
  carlist: '/api/v1/car/profile/carlist',
  contract: '/api/v1/car/profile/{carId}/contract',
  odometer: '/api/v1/car/status/{carId}/odometer',
  dte: '/api/v1/car/status/{carId}/dte',
  evBattery: '/api/v1/car/status/{carId}/ev/battery',
  evCharging: '/api/v1/car/status/{carId}/ev/charging',
  lowFuelLight: '/api/v1/car/status/warning/{carId}/lowFuelLight',
  tirePressureLamp: '/api/v1/car/status/warning/{carId}/tirePressureLamp',
  lampWire: '/api/v1/car/status/warning/{carId}/lampWire',
  smartKeyBattery: '/api/v1/car/status/warning/{carId}/smartKeyBattery',
  washerFluid: '/api/v1/car/status/warning/{carId}/washerFluid',
  breakOil: '/api/v1/car/status/warning/{carId}/breakOil',
  engineOil: '/api/v1/car/status/warning/{carId}/engineOil',
};
export const HD_WARNINGS = ['lowFuelLight', 'tirePressureLamp', 'lampWire', 'smartKeyBattery', 'washerFluid', 'breakOil', 'engineOil'];
export function hdPaths(env) {
  let o = {};
  try { o = JSON.parse(env.HD_PATHS || '{}') || {}; } catch {}
  const out = { ...HD_PATHS_DEFAULT };
  for (const [k, v] of Object.entries(o)) if (k in out && typeof v === 'string' && v.startsWith('/')) out[k] = v;
  return out;
}
const hdPath = (env, key, carId) => hdPaths(env)[key].replace('{carId}', encodeURIComponent(carId || ''));
const toKm = (v) => (v && Number.isFinite(Number(v.value)) ? Math.round(Number(v.value) * (HD_UNITS[v.unit] ?? 1) * 10) / 10 : null);
// 경고등 응답에서 켜짐/꺼짐 값을 찾아요 (필드 이름이 문서마다 달라도 동작하도록)
export function hdLamp(j) {
  if (!j || typeof j !== 'object') return null;
  const yes = (v) => v === true || v === 1 || v === '1' || v === 'Y' || v === 'ON' || v === 'on';
  const no = (v) => v === false || v === 0 || v === '0' || v === 'N' || v === 'OFF' || v === 'off';
  for (const k of ['status', 'value', 'lampStatus', 'warning', 'state', 'onOff']) {
    if (k in j) { if (yes(j[k])) return true; if (no(j[k])) return false; }
  }
  for (const [k, v] of Object.entries(j)) {
    if (/msgid|timestamp|date|time/i.test(k)) continue;
    if (typeof v === 'boolean') return v;
  }
  return null;
}
export function hdContract(j) {
  const out = {};
  const walk = (o) => { for (const [k, v] of Object.entries(o || {})) {
    if (v && typeof v === 'object') walk(v);
    else if (/^\d{8}/.test(String(v))) {
      const d = String(v); const iso = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
      if (/free|end|expire|exp/i.test(k)) out.freeEnd = out.freeEnd || iso;
      else if (/start|join|reg|open|subs/i.test(k)) out.joined = out.joined || iso;
    } } };
  walk(j);
  return out;
}
const hdKey = (id) => 'hd:' + id;
const hdDataOrigin = (env) => HD_DATA[env.HD_STAGE === 'prd' ? 'prd' : 'dev'];
const hdBasic = (env) => 'Basic ' + btoa(`${env.HD_CLIENT_ID}:${env.HD_CLIENT_SECRET}`);
const randomState = () => b64u(crypto.getRandomValues(new Uint8Array(24)));

async function hdToken(env, fields) {
  const r = await fetch(HD_ACCOUNT + '/api/v1/user/oauth2/token', {
    method: 'POST',
    headers: { Authorization: hdBasic(env), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) {
    const e = new Error('token ' + r.status + ' ' + String(t.errCode || '') + ' ' + String(t.errMsg || t.error || '').slice(0, 120));
    e.code = String(t.errCode || r.status); e.rejected = r.status >= 400 && r.status < 500; throw e;
  }
  return t;
}
// 접근 토큰은 1시간, 갱신 토큰은 90일 유효해요(현대 규격서). 응답의 expires_in 이 더 길게 와도 1시간 안에서 미리 갱신해요.
const HD_ACCESS_MAX = 3600;
export const hdExpAt = (t) => Date.now() + (Math.min(Number(t.expires_in) || HD_ACCESS_MAX, HD_ACCESS_MAX) - 120) * 1000;
const hdRefreshing = new WeakMap();
// 같은 요청 안에서 여러 API 를 한꺼번에 불러도 갱신은 한 번만 해요
async function hdRefresh(env, rec) {
  if (!rec.refresh) throw new Error('need-login no-refresh');
  if (hdRefreshing.has(rec)) return hdRefreshing.get(rec);
  const job = (async () => {
    try {
      const t = await hdToken(env, { grant_type: 'refresh_token', refresh_token: rec.refresh, redirect_uri: rec.redirect || '' });
      rec.access = t.access_token;
      rec.exp = hdExpAt(t);
      if (t.refresh_token) rec.refresh = t.refresh_token;
      rec.tokAt = Date.now();
      rec.dirty = true;
      return rec.access;
    } catch (e) {
      // 현대가 갱신 토큰을 거절했을 때만 '다시 로그인'. 잠깐 오류면 다음에 다시 시도해요
      if (e.rejected) { const x = new Error('need-login refresh ' + e.code); x.code = e.code; throw x; }
      throw e;
    } finally { hdRefreshing.delete(rec); }
  })();
  hdRefreshing.set(rec, job);
  return job;
}
async function hdAccess(env, rec) {
  if (rec.access && rec.exp > Date.now() + 60000) return rec.access;
  return hdRefresh(env, rec);
}
async function hdGet(env, rec, path) {
  let token = await hdAccess(env, rec);
  for (let tryNo = 0; ; tryNo++) {
    const r = await fetch(hdDataOrigin(env) + path, { headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } });
    const j = await r.json().catch(() => ({}));
    const code = String(j.errCode || r.status);
    const expired = (r.status === 401 && !j.errCode) || code === '4011';
    if (expired && tryNo === 0) {
      // 토큰이 생각보다 일찍 끝났어요: 갱신해서 한 번 더 (다른 호출이 이미 갱신했으면 그 토큰으로)
      token = rec.access && rec.access !== token ? rec.access : await hdRefresh(env, rec);
      continue;
    }
    if (expired || code === '4012') { rec.exp = 0; rec.dirty = true; throw new Error('need-login ' + code); }
    if (!r.ok || j.errCode) {
      const e = new Error('api ' + code + ' ' + String(j.errMsg || '').slice(0, 120));
      e.code = code; e.status = r.status; throw e;
    }
    return j;
  }
}
// 저장할 때 다른 요청이 그사이 더 새 토큰을 써 뒀으면 그 토큰을 지켜요(옛 토큰으로 덮어쓰지 않기)
export async function hdSave(env, key, rec) {
  delete rec.dirty;
  const cur = await env.SUBS.get(key, 'json').catch(() => null);
  if (cur && (cur.tokAt || 0) > (rec.tokAt || 0)) { rec.access = cur.access; rec.refresh = cur.refresh; rec.exp = cur.exp; rec.tokAt = cur.tokAt; }
  await env.SUBS.put(key, JSON.stringify(rec));
}
export function hdParseOdometers(j) {
  const rows = Array.isArray(j && j.odometers) ? j.odometers : [];
  return rows
    .filter((x) => x && /^\d{8}$/.test(String(x.date)) && Number.isFinite(x.value) && x.value >= 0)
    .map((x) => ({
      date: `${String(x.date).slice(0, 4)}-${String(x.date).slice(4, 6)}-${String(x.date).slice(6, 8)}`,
      km: Math.round(x.value * (HD_UNITS[x.unit] ?? 1)),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
// 날짜별 주행거리 보관함: 앱을 안 연 날도 서버가 받아 둔 값을 앱이 다음에 열 때 채워요.
export const HD_HIST_DAYS = 400;
export function hdMergeHist(rec, rows) {
  const h = rec.hist || {};
  for (const r of rows || []) if (r && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.km > 0) h[r.date] = r.km;
  const ks = Object.keys(h).sort();
  for (const k of ks.slice(0, Math.max(0, ks.length - HD_HIST_DAYS))) delete h[k];
  rec.hist = h;
  return rec;
}
export const hdHistRows = (rec) => Object.keys(rec.hist || {}).sort().map((date) => ({ date, km: rec.hist[date] }));

// 매일 밤 23:50~23:59(한국 시간)에 연결된 차마다 한 번씩 누적 km 를 받아 보관해요.
export const HD_DAILY_AT = 23 * 60 + 50;
export async function hdDaily(env, date = new Date()) {
  if (!env.HD_CLIENT_ID || !env.HD_CLIENT_SECRET || !env.SUBS || !env.SUBS.list) return [];
  const now = localNow('Asia/Seoul', date);
  if (now.min < HD_DAILY_AT) return [];
  const done = [];
  let cursor;
  do {
    const l = await env.SUBS.list({ prefix: 'hd:', cursor });
    for (const k of l.keys || []) {
      const rec = await env.SUBS.get(k.name, 'json');
      if (!rec || !rec.carId || rec.daily === now.day || (rec.dailyErr && rec.dailyErr.day === now.day && rec.dailyErr.stop)) continue;
      try {
        const rows = hdParseOdometers(await hdGet(env, rec, hdPath(env, 'odometer', rec.carId)));
        hdMergeHist(rec, rows);
        rec.cache = { at: Date.now(), rows };
        if (rows.length) rec.last = rows[rows.length - 1];
        rec.daily = now.day;
        delete rec.dailyErr;
        done.push(k.name);
      } catch (e) {
        // 다시 로그인이 필요하면 그날은 그만, 그 밖의 오류는 23:59 까지 1분마다 다시 시도
        rec.dailyErr = { day: now.day, code: e.code || String(e.message || e).slice(0, 40), stop: String(e.message || e).startsWith('need-login') };
      }
      await hdSave(env, k.name, rec);
    }
    cursor = l.list_complete ? null : l.cursor;
  } while (cursor);
  return done;
}

function okReturn(env, ret) {
  try {
    const u = new URL(ret);
    if (u.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) return null;
    if (env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN !== '*' && u.origin !== env.ALLOWED_ORIGIN) return null;
    u.hash = '';
    return u.toString();
  } catch { return null; }
}

export async function hdHandle(req, env, pathname, json) {
  const self = new URL(req.url).origin;
  const redirectUri = self + '/hd/callback';
  if (!env.HD_CLIENT_ID || !env.HD_CLIENT_SECRET) return json({ error: 'not-configured' }, 501);

  if (req.method === 'GET' && pathname === '/hd/login') {
    const q = new URL(req.url).searchParams;
    const id = q.get('id'), ret = okReturn(env, q.get('return') || '');
    if (!validId(id) || !ret) return new Response('잘못된 요청이에요.', { status: 400 });
    const state = randomState();
    await env.SUBS.put('hdstate:' + state, JSON.stringify({ id, ret }), { expirationTtl: 600 });
    const p = new URLSearchParams({ client_id: env.HD_CLIENT_ID, redirect_uri: redirectUri, response_type: 'code', state });
    return Response.redirect(HD_ACCOUNT + '/api/v1/user/oauth2/authorize?' + p.toString(), 302);
  }

  if (req.method === 'GET' && pathname === '/hd/callback') {
    const q = new URL(req.url).searchParams;
    const st = q.get('state') || '';
    const saved = st ? await env.SUBS.get('hdstate:' + st, 'json') : null;
    if (!saved) return new Response('연결 요청이 만료됐어요. 차계부에서 다시 연결해 주세요.', { status: 400 });
    await env.SUBS.delete('hdstate:' + st);
    const back = (tag) => Response.redirect(saved.ret + '#hd-' + tag, 302);
    if (!q.get('code')) return back('denied');
    try {
      const t = await hdToken(env, { grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri });
      const rec = { access: t.access_token, refresh: t.refresh_token || null, exp: hdExpAt(t), tokAt: Date.now(), redirect: redirectUri, linkedAt: new Date().toISOString() };
      try {
        const cl = await hdGet(env, rec, hdPath(env, 'carlist'));
        rec.cars = (cl.cars || []).filter((c) => c && c.carId).map((c) => ({ carId: String(c.carId), name: c.carSellname || c.carName || '', nickname: c.carNickname || '', type: c.carType || '' }));
        if (rec.cars.length === 1) rec.carId = rec.cars[0].carId;
      } catch (e) { rec.carError = String(e.message || e).slice(0, 200); }
      delete rec.dirty;
      await env.SUBS.put(hdKey(saved.id), JSON.stringify(rec));
      return back('ok');
    } catch (e) {
      console.log('hd callback', String(e));
      return back('error');
    }
  }

  // 개인정보 제3자 제공 동의(데이터 API): 브라우저가 현대 동의 화면으로 POST → 동의하면 /hd/agreed 로 돌아와요
  if (req.method === 'GET' && pathname === '/hd/agree') {
    const q = new URL(req.url).searchParams;
    const id = q.get('id'), ret = okReturn(env, q.get('return') || '');
    if (!validId(id) || !ret) return new Response('잘못된 요청이에요.', { status: 400 });
    const rec = await env.SUBS.get(hdKey(id), 'json');
    if (!rec) return Response.redirect(ret + '#hd-error', 302);
    let access;
    try { access = await hdAccess(env, rec); } catch (e) { return Response.redirect(ret + (String(e.message || e).startsWith('need-login') ? '#hd-relogin' : '#hd-error'), 302); }
    if (rec.dirty) await hdSave(env, hdKey(id), rec);
    const state = randomState();
    await env.SUBS.put('hdagree:' + state, JSON.stringify({ id, ret }), { expirationTtl: 600 });
    const at = (v) => String(v).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
    const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="referrer" content="no-referrer"><title>정보 제공 동의</title>'
      + '<body style="font-family:sans-serif;padding:24px"><p>현대자동차 정보 제공 동의 화면으로 이동하고 있어요…</p>'
      + '<form id="f" method="post" action="' + at(hdDataOrigin(env) + '/api/v1/car-service/terms/agreement') + '">'
      + '<input type="hidden" name="token" value="' + at('Bearer ' + access) + '"><input type="hidden" name="state" value="' + at(state) + '">'
      + '<button>계속</button></form><script>document.getElementById("f").submit()</script>';
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  }
  if (req.method === 'GET' && pathname === '/hd/agreed') {
    const q = new URL(req.url).searchParams;
    // 규격서 예시처럼 '&?state=' 로 돌아와도 받아요
    const st = q.get('state') || q.get('?state') || '';
    const saved = st ? await env.SUBS.get('hdagree:' + st, 'json') : null;
    if (!saved) return new Response('동의 요청이 만료됐어요. 차계부에서 다시 눌러 주세요.', { status: 400 });
    await env.SUBS.delete('hdagree:' + st);
    const err = q.get('errCode');
    if (err) return Response.redirect(saved.ret + '#hd-agreeerr-' + String(err).replace(/\D/g, '').slice(0, 6), 302);
    const rec = await env.SUBS.get(hdKey(saved.id), 'json');
    if (rec) {
      rec.agreed = { at: new Date().toISOString(), userId: String(q.get('userId') || '').slice(0, 100) };
      delete rec.revoked; delete rec.cache; delete rec.vcache;
      await env.SUBS.put(hdKey(saved.id), JSON.stringify(rec));
    }
    return Response.redirect(saved.ret + '#hd-agreed', 302);
  }
  // 현대가 보내는 알림(서비스 해지 · 차량 삭제 · 동의 철회): 그 사용자를 표시만 해 두고 200
  if (pathname === '/hd/revoked') {
    const t = await req.text().catch(() => '');
    let b; try { b = JSON.parse(t); } catch { b = Object.fromEntries(new URLSearchParams(t)); }
    b = b && typeof b === 'object' ? b : {};
    const uid = String(b.userId || b.userid || '');
    const type = String(b.type || b.eventType || '').slice(0, 40);
    console.log('hd revoked', JSON.stringify({ keys: Object.keys(b), type }));
    if (uid && env.SUBS.list) {
      let cursor;
      do {
        const l = await env.SUBS.list({ prefix: 'hd:', cursor });
        for (const k of l.keys || []) {
          const rec = await env.SUBS.get(k.name, 'json');
          if (rec && rec.agreed && rec.agreed.userId === uid) { rec.revoked = { at: new Date().toISOString(), type }; delete rec.agreed; await env.SUBS.put(k.name, JSON.stringify(rec)); }
        }
        cursor = l.list_complete ? null : l.cursor;
      } while (cursor);
    }
    return json({ result: 'ok' });
  }

  if (req.method !== 'POST') return json({ error: 'not found' }, 404);
  let body; try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (!validId(body.id)) return json({ error: 'bad id' }, 400);
  const rec = await env.SUBS.get(hdKey(body.id), 'json');
  const persist = async () => { if (rec && rec.dirty) await hdSave(env, hdKey(body.id), rec); };

  if (pathname === '/hd/status') {
    if (!rec) return json({ connected: false, stage: env.HD_STAGE === 'prd' ? 'prd' : 'dev' });
    return json({ connected: true, stage: env.HD_STAGE === 'prd' ? 'prd' : 'dev', cars: rec.cars || [], carId: rec.carId || null, carError: rec.carError || null, last: rec.last || null, agreed: !!rec.agreed, revoked: !!rec.revoked });
  }
  if (pathname === '/hd/disconnect') {
    if (rec && rec.access) { try { await fetch(HD_ACCOUNT + '/api/v1/user/oauth2/token', { method: 'POST', headers: { Authorization: hdBasic(env), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'delete', access_token: rec.access, redirect_uri: redirectUri }).toString() }); } catch {} }
    await env.SUBS.delete(hdKey(body.id));
    return json({ connected: false });
  }
  if (!rec) return json({ error: 'not-connected' }, 404);
  if (pathname === '/hd/select') {
    if (!(rec.cars || []).some((c) => c.carId === body.carId)) return json({ error: 'bad car' }, 400);
    rec.carId = body.carId; rec.dirty = true; await persist();
    return json({ ok: true });
  }
  if (pathname === '/hd/odometer') {
    if (!rec.carId) return json({ error: 'no-car', cars: rec.cars || [] }, 409);
    // 30분 이내에 가져온 값이 있으면 그대로 (현대 서버 호출 줄이기)
    if (!body.force && rec.cache && Date.now() - rec.cache.at < 30 * 60000) return json({ odometers: rec.hist ? hdHistRows(rec) : rec.cache.rows, fetchedAt: new Date(rec.cache.at).toISOString(), cached: true });
    try {
      const j = await hdGet(env, rec, hdPath(env, 'odometer', rec.carId));
      const rows = hdParseOdometers(j);
      rec.cache = { at: Date.now(), rows };
      hdMergeHist(rec, rows);
      if (rows.length) rec.last = rows[rows.length - 1];
      rec.dirty = true; await persist();
      return json({ odometers: hdHistRows(rec), fetchedAt: new Date().toISOString() });
    } catch (e) {
      await persist();
      const m = String(e.message || e);
      return json({ error: m.startsWith('need-login') ? 'need-login' : 'api-error', code: e.code || null, detail: m.slice(0, 300) }, m.startsWith('need-login') ? 401 : 502);
    }
  }
  const isEv = () => /EV|PHEV|FCEV/.test(((rec.cars || []).find((c) => c.carId === rec.carId) || {}).type || '');
  if (pathname === '/hd/vehicle') {
    if (!rec.carId) return json({ error: 'no-car', cars: rec.cars || [] }, 409);
    if (!body.force && rec.vcache && Date.now() - rec.vcache.at < 30 * 60000) return json({ ...rec.vcache.data, cached: true });
    const keys = ['dte', 'contract', ...HD_WARNINGS, ...(isEv() ? ['evBattery', 'evCharging'] : [])];
    const res = await Promise.allSettled(keys.map((k) => hdGet(env, rec, hdPath(env, k, rec.carId))));
    if (res.some((r) => r.status === 'rejected' && String(r.reason && r.reason.message).startsWith('need-login'))) { await persist(); return json({ error: 'need-login' }, 401); }
    const data = { warnings: {}, errors: {}, fetchedAt: new Date().toISOString() };
    keys.forEach((k, i) => {
      const r = res[i];
      if (r.status === 'rejected') { data.errors[k] = (r.reason && r.reason.code) || 'error'; if (HD_WARNINGS.includes(k)) data.warnings[k] = null; return; }
      const v = r.value;
      if (k === 'dte') data.dte = toKm(v);
      else if (k === 'contract') data.contract = hdContract(v);
      else if (k === 'evBattery') data.evBattery = Number.isFinite(Number(v.soc)) ? Number(v.soc) : null;
      else if (k === 'evCharging') data.evCharging = v.batteryCharge === true;
      else data.warnings[k] = hdLamp(v);
    });
    rec.vcache = { at: Date.now(), data }; rec.dirty = true; await persist();
    return json(data);
  }
  if (pathname === '/hd/check') {
    // API 점검: 각 데이터 API를 한 번씩 불러 응답 여부를 알려줘요
    const keys = ['carlist', ...(rec.carId ? ['contract', 'odometer', 'dte', ...HD_WARNINGS, ...(isEv() ? ['evBattery', 'evCharging'] : [])] : [])];
    const out = [];
    for (const k of keys) {
      const path = hdPath(env, k, rec.carId);
      try { await hdGet(env, rec, path); out.push({ key: k, path: hdPaths(env)[k], ok: true }); }
      catch (e) { const m = String(e.message || e); if (m.startsWith('need-login')) { await persist(); return json({ error: 'need-login' }, 401); } out.push({ key: k, path: hdPaths(env)[k], ok: false, code: e.code || null, status: e.status || null }); }
    }
    await persist();
    return json({ stage: env.HD_STAGE === 'prd' ? 'prd' : 'dev', results: out });
  }
  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(req, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    const json = (o, status = 200) =>
      new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

    const { pathname } = new URL(req.url);
    if (pathname.startsWith('/hd/')) return hdHandle(req, env, pathname, json);
    if (req.method === 'GET' && pathname === '/vapid') return new Response(env.VAPID_PUBLIC_KEY, { headers: cors });
    if (req.method === 'GET' && pathname === '/') return new Response('마이 차계부 알림 서버 OK' + (env.HD_CLIENT_ID ? ' · 블루링크 연동 준비됨' : ''), { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
    if (req.method !== 'POST') return json({ error: 'not found' }, 404);

    let body;
    try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
    if (!validId(body.id)) return json({ error: 'bad id' }, 400);
    const all = await load(env);

    if (pathname === '/subscribe') {
      const s = body.subscription;
      if (!s || typeof s.endpoint !== 'string' || !/^https:\/\//.test(s.endpoint)) return json({ error: 'bad subscription' }, 400);
      const times = (Array.isArray(body.times) ? body.times : []).filter((t) => /^\d{2}:\d{2}$/.test(t)).slice(0, 12);
      const prev = all[body.id] || {};
      all[body.id] = {
        subscription: { endpoint: s.endpoint, keys: s.keys || {} },
        times,
        tz: typeof body.tz === 'string' ? body.tz.slice(0, 64) : 'Asia/Seoul',
        doneDate: body.doneDate || prev.doneDate || null,
        lastSlot: prev.lastSlot || null,
        updatedAt: new Date().toISOString(),
      };
      await save(env, all);
      return json({ ok: true, times });
    }
    if (pathname === '/done') {
      if (!all[body.id]) return json({ error: 'unknown id' }, 404);
      all[body.id].doneDate = body.date || null;
      await save(env, all);
      return json({ ok: true });
    }
    if (pathname === '/unsubscribe') {
      delete all[body.id];
      await save(env, all);
      return json({ ok: true });
    }
    if (pathname === '/test') {
      const rec = all[body.id];
      if (!rec) return json({ error: 'unknown id' }, 404);
      const r = await sendPush(rec.subscription, env);
      if (r === 'gone') { delete all[body.id]; await save(env, all); }
      return json({ result: r }, r === 'ok' ? 200 : 502);
    }
    return json({ error: 'not found' }, 404);
  },

  async scheduled(event, env, ctx) {
    const at = new Date(event.scheduledTime || Date.now());
    ctx.waitUntil(Promise.allSettled([runCron(env, at), hdDaily(env, at)]));
  },
};
