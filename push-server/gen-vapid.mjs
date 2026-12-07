// VAPID(푸시 알림용) 키 만들기
//  - PC에서: node gen-vapid.mjs            → 화면에 키를 보여줘요
//  - 자동 배포(GitHub Actions)에서: node gen-vapid.mjs --out <폴더>  → 화면에 출력하지 않고 파일로만 저장해요
// 개인키는 절대 공개하지 마세요.
import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = privateKey.export({ format: 'jwk' });
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
const priv = JSON.stringify({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, d: jwk.d });

const i = process.argv.indexOf('--out');
if (i > 0 && process.argv[i + 1]) {
  writeFileSync(join(process.argv[i + 1], 'vapid_public.txt'), pub);
  writeFileSync(join(process.argv[i + 1], 'vapid_private.txt'), priv);
  console.log('VAPID 키를 만들었어요 (값은 출력하지 않아요).');
} else {
  console.log('\n[1] VAPID_PUBLIC_KEY\n' + pub);
  console.log('\n[2] VAPID_PRIVATE_JWK (wrangler secret put 할 때 붙여넣기)\n' + priv + '\n');
}
