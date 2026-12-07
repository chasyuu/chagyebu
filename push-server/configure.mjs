// GitHub Actions에서 실행: GitHub 저장소 설정값(Variables)으로 wrangler.toml을 채우고,
// KV 저장소가 없으면 자동으로 만들어요. 비밀값은 출력하지 않아요.
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const WR = process.env.WRANGLER_CMD || 'npx --yes wrangler@4';
const run = (cmd) => execSync(`${WR} ${cmd}`, { encoding: 'utf8', cwd: tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
const KV_TITLE = 'chagyebu-subs';

function findKv() {
  let list = [];
  try { list = JSON.parse(run('kv namespace list')); } catch (e) { throw new Error('KV 목록을 읽지 못했어요. Cloudflare API 토큰 권한(Workers KV Storage 편집)을 확인하세요.'); }
  const hit = list.find((n) => n.title === KV_TITLE) || list.find((n) => /chagyebu.*subs/i.test(n.title || ''));
  return hit ? hit.id : null;
}

let kvId = (process.env.KV_ID || '').trim();
if (!kvId) {
  kvId = findKv();
  if (!kvId) {
    console.log(`KV 저장소(${KV_TITLE})가 없어서 새로 만들어요.`);
    run(`kv namespace create ${KV_TITLE}`);
    kvId = findKv();
  }
  if (!kvId) throw new Error('KV 저장소 id를 찾지 못했어요.');
  console.log('KV 저장소를 찾았어요.');
}

const vals = {
  VAPID_SUBJECT: process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
  ALLOWED_ORIGIN: process.env.ALLOWED_ORIGIN || '*',
  HD_CLIENT_ID: process.env.HD_CLIENT_ID || '',
  HD_STAGE: process.env.HD_STAGE === 'prd' ? 'prd' : 'dev',
};
const p = new URL('./wrangler.toml', import.meta.url);
let s = readFileSync(p, 'utf8');
s = s.replace(/^(id\s*=\s*)".*"$/m, `$1"${kvId}"`);
for (const [k, v] of Object.entries(vals)) {
  const safe = String(v).replace(/["\\\n\r]/g, '');
  if (new RegExp(`^${k}\\s*=`, 'm').test(s)) s = s.replace(new RegExp(`^(${k}\\s*=\\s*)".*"$`, 'm'), `$1"${safe}"`);
  else s = s.replace(/^\[vars\]$/m, `[vars]\n${k} = "${safe}"`);
}
// HD_PATHS: 블루링크 API 경로 덮어쓰기(JSON). TOML 리터럴 문자열('...')로 넣어요.
s = s.replace(/^HD_PATHS\s*=.*$\n?/m, '');
const hp = (process.env.HD_PATHS || '').trim();
if (hp) {
  try {
    const o = JSON.parse(hp);
    const compact = JSON.stringify(o).replace(/'/g, '');
    s = s.replace(/^\[vars\]$/m, `[vars]\nHD_PATHS = '${compact}'`);
    console.log('HD_PATHS 적용: ' + Object.keys(o).join(', '));
  } catch { console.log('::warning::HD_PATHS 값이 올바른 JSON이 아니라서 무시했어요.'); }
}
writeFileSync(p, s);
console.log('wrangler.toml 설정 완료 (블루링크: ' + (vals.HD_CLIENT_ID ? '사용, ' + vals.HD_STAGE : '사용 안 함') + ')');
