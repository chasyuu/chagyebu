# 마이 차계부 (chagyebu) — 프로젝트 정리

> 이 파일은 Claude Code가 이 저장소에서 작업할 때 먼저 읽는 프로젝트 요약이에요.
> 2026-11-17 ~ 2026-12-14 claude.ai 대화에서 만든 내용과 결정 사항을 정리했어요.
> 사용자와는 **한국어**로 대화하고, 앱 화면 문구도 한국어(해요체)로 써요.

---

## 1. 한 줄 요약

현대 **블루링크 앱 스타일**의 개인용 차계부 웹앱(PWA)이에요. **공임나라식 소모품 관리**(부품가·공임·작업일·주행거리·교체 주기), 비정기 정비 기록, 주유·세차·기타 비용, 월별·연별 지출 통계, 매일 주행거리 기록으로 소모품 예상 교체일을 계산하는 기능이 있어요. 서버를 붙이면 푸시 알림과 **블루링크(현대 디벨로퍼스) 주행거리 자동 기록**까지 돼요.

## 2. 사용자와 사용 환경

- 차량: **현대 팰리세이드 LX2 (1세대, 2018~2024)**. 사양은 3.8 V6 가솔린 / 2.2 디젤, 7·8인승이에요.
  - ⚠️ 2.5 터보 가솔린 / 2.5 터보 하이브리드는 **LX3(2세대, 2025~)** 사양이에요. 예전에 둘을 혼동했다가 사용자에게 지적받았어요.
- 기기: 안드로이드와 아이폰을 둘 다 쓰고, **갤럭시 폴드**로 바꿀 예정이에요. 그래서 폴더블 화면 대응이 필요해요.
- GitHub: `chasyuu/chagyebu` (Public, main 브랜치). GitHub Pages로 앱을 배포해요.
- 사용자 성향: 결과를 빨리 보고 싶어 하고, 안 되는 건 이유와 대안을 짧고 분명하게 듣길 원해요. 비전문가라 설정 가이드는 클릭 단위로 써요.

## 3. 저장소 구조

```
chagyebu/
├─ CLAUDE.md                       ← 이 파일
├─ README.md                       ← 사용자용 설치 가이드 (1~6단계)
├─ 깃허브_클라우드_연동_가이드.md    ← GitHub Actions + Cloudflare 자동 배포 가이드
├─ .github/workflows/
│   ├─ deploy-app.yml              ← app/ → GitHub Pages (Variables로 설정값 주입, 캐시 이름 자동 갱신)
│   └─ deploy-server.yml           ← push-server/ → Cloudflare Workers (KV·VAPID 키 자동 생성)
├─ app/                            ← ★ 앱 소스 (단일 파일 앱)
│   ├─ index.html                  ← HTML+CSS+JS 전부 (~156KB, 빌드 도구 없음)
│   ├─ sw.js                       ← 서비스워커: 오프라인 캐시 + 푸시 알림 표시
│   ├─ manifest.webmanifest
│   └─ icons/                      ← PIL로 생성한 아이콘 (192/512/maskable/apple/badge)
├─ push-server/                    ← Cloudflare Worker (푸시 알림 + 블루링크)
│   ├─ worker.js
│   ├─ wrangler.toml               ← 자동 배포 시 configure.mjs가 Variables 값으로 채움
│   ├─ configure.mjs               ← CI용: wrangler.toml 채우기, KV 자동 생성
│   └─ gen-vapid.mjs               ← VAPID 키 생성 (--out 폴더 옵션은 CI용, 출력 안 함)
├─ tests/
│   ├─ worker.test.mjs             ← 푸시 서버 테스트 (VAPID JWT 검증, 크론 로직, 라우트)
│   └─ hd.test.mjs                 ← 블루링크 서버 테스트 (가짜 현대 서버)
└─ index.html, sw.js, manifest.webmanifest, icons/   ← ⚠️ 예전 방식의 사본 (아래 참고)
```

- **맨 위 `index.html` 등은 예전 방식(브랜치 루트 배포)에서 쓰던 사본이에요.** Pages Source가 'GitHub Actions'로 바뀐 게 확인되면 지워도 돼요. 2026-12-07 push 때 'pages build and deployment'(브랜치 방식)와 '앱 배포'(Actions 방식)가 둘 다 실행됐어요. 사용자에게 Settings → Pages → Source 확인을 요청했지만 아직 답을 못 받았어요. 지우기 전에 확인하세요.
- **앱 코드를 고치면 `app/index.html`만 수정해요.** 루트 사본을 계속 둘 경우에는 같이 복사해요.
- **claude.ai 아티팩트 버전도 있어요:** https://claude.ai/artifact/VjfvKyqv38VJt9soMcMQmP
  - 같은 `index.html`을 아티팩트로 게시한 버전이에요. 데이터는 아티팩트 `db` capability로 사용자 계정에 저장돼요.
  - 아티팩트 iframe 안에서는 `inFrame`이 true라서 서비스워커, 푸시, 드라이브, 블루링크, 외부 사진 기능이 자동으로 숨겨져요.

## 4. 앱 기능 (app/index.html)

화면은 해시 라우팅(`#home`, `#parts`, `#history`, `#stats`, `#garage`)으로 나뉘어요. 기록 입력과 수정은 하단 시트(sheet)에서 해요.

| 영역 | 내용 |
|---|---|
| 홈 | **계기판(v2, 2026-12-16)**: 큰 누적 km(누르면 주행 일지) + 데이터 출처(블루링크/직접), 주행 가능·오늘·하루 평균 3칸, 블루링크 미연결 시 연결/직접 입력 버튼. '확인할 것' 목록 하나(블루링크 경고등 → 교체 지난 소모품 → 곧 교체 → 보험 갱신 30일 전 → 6·12월 자동차세 → 주행 입력 알림 → 백업, 최대 5개, 각각 바로 기록 버튼). 다가오는 교체 3개, 이번 달·올해 지출, 최근 기록 3개. 기록은 + 버튼 |
| 소모품 | 항목별 km·개월 주기, 진행 바, 남은 km/일, **예상 교체일**(하루 평균 주행으로 계산), 교체 기록·이력·주기 설정, 추천 항목 15개 |
| 기록 (타임라인, v2) | 종류 8개: `parts`(소모품), `repair`(비정기 정비), `fuel`(주유), `toll`(통행료), `tax`(세금: 자동차세 1기/2기/연납 등), `ins`(자동차보험: 보험사·다음 갱신일 → 차량 `insRenew/insurer/insAmt`), `wash`(세차), `etc`(주차·검사·용품·과태료). 예전 `etc`의 보험/자동차세/통행료 기록은 `kindOf`가 새 종류로 읽어요. 차량이 2대 이상이면 '전체 N대'가 기본: 차별 올해 지출 카드, 월 제목 옆 차별 합계, 줄마다 차량 색 점(`vHex`). 주유·통행료·세차가 한 달에 같은 차로 3건 이상이면 '주유 3건'처럼 묶어서 접어요(`<details>`). 기록 시트에서 차량을 고를 수 있어요. 수기 입력만 지원(하이패스·위택스·보험사 공개 API 없음) |
| 지출통계 | 연도 전환, 월별 누적 막대(클릭 시 상세), 유형별 비중, 부품가 vs 공임, 주행·유류비(연간 km, km당 유지비, 평균 연비·단가, 세차), 큰 지출 TOP, 연도별 |
| 내 차량 | 차량 여러 대, 차량 모습(차체·색상·**차종 선택**·사진), 주행거리 알림 시간, 휴대폰 푸시, **블루링크 연동**, **드라이브에 백업**, 구글 드라이브 자동 동기화(고급), 데이터 저장 안내, 텍스트 백업/복원 |

**차량 모습**
- `carSVG(type,color,uid)`: SVG 일러스트. 차체는 `sedan` / `suv` / `hatch`와 차종 전용 `palisade`(LX2) / `palisade3`(LX3)가 있어요.
- `CAR_MODELS`: 차종 목록이에요. 지금은 팰리세이드 LX2와 LX3만 있어요. 고르면 그림·연료·이름이 자동으로 적용되고, 위키미디어 사진을 검색해요.
- 사진: 사용자가 올린 사진, 또는 **Wikimedia Commons 공개 라이선스 사진**이에요.
  - 위키미디어 사진은 `wmSearch` → `applyWm` 순서로 가져와요. `toEnQueries`가 한글 차명을 영문으로 바꿔요.
  - 사진에는 촬영자·라이선스·출처 링크를 반드시 표시해요(`creditHTML`).

**폴더블 대응 (CSS만 사용)**
- `max-width:360px`: 커버 화면이에요. 글자와 여백을 줄여요.
- `min-width:600px`: 펼친 화면이에요. 왼쪽 레일 메뉴와 `.layout` 2단 구성으로 바뀌고, 시트는 가운데 대화상자로 떠요.
- `horizontal-viewport-segments` / `vertical-viewport-segments`: 힌지를 피해서 배치해요.

**빠른 기록 시트 (`recordForm` / `saveRecordFromForm`, v2)**
- 종류 아이콘 5개 → 소모품은 항목 칩을 **여러 개** 골라 항목별 부품가만 입력(같은 날짜·km·정비소로 항목마다 기록 1개씩 생성, 공임은 첫 기록에만). 다른 종류는 큰 금액 칸 하나.
- 날짜는 오늘, 주행거리는 블루링크/현재 km로 미리 채움. 공임·정비소(최근 4곳 칩, `chagyebu.shops`)·부품 규격·메모는 '더보기'로 접어 둠.
- 정비 분류는 내용 문구로 자동 추정(`REPAIR_CAT_OF`). 주유는 금액만 넣어도 저장, 주유량·단가·가득은 선택.

**화면 모드 (2026-12-16)**: `<html data-theme=dark|light>`. head 의 작은 스크립트가 그리기 전에 정해요(`chagyebu.theme` = auto|light|dark, auto 는 prefers-color-scheme). 밝은 화면 색은 `</style>` 바로 앞 `[data-theme=light]` 묶음에만 있어요 — 새 CSS 에 어두운 색을 박지 말고 토큰을 쓰고, 꼭 필요하면 밝은 화면 덮어쓰기도 같이 넣어요. 내 차량 → 화면 칸에서 고름. 밝은 화면 토큰: 배경 #F3F5F9, 카드 #FFFFFF, 글자 #111A28, 보조 #5A6678, 강조 #1B87C9.

**디자인 토큰 (v2)**: 배경 #0F1724, 카드 #172234, 글자 #EEF2F7, 보조 #8A97AB, 강조 #4FB3E8, 주황 #F2A93B, 빨강 #F0625A, 초록 #3CC48F. 색은 상태 표시에만 써요. 숫자는 Saira Semi Condensed(`--num`), 본문은 Noto Sans KR.

## 5. 데이터 · 저장 구조

- **로컬 모드(설치형 PWA):** `localStorage`
  - `my-chagyebu.v1`: `{garage:S, records:R}`
  - `my-chagyebu.photos`: `P = {vehicleId: {data(dataURL ≤200KB), ts, credit}}`
- **아티팩트 모드:** `db` capability
  - 차량·설정: `data/users/<uid>/garage` 문서
  - 기록: `.../garage/records/<id>` 컬렉션
  - 사진: `.../garage/photos/<vid>`
- `S` (garage):
  - `vehicles[]`: `{id,name,model,modelId,plate,year,fuel,odo,odoDate,body,color,log:{date:km},logTs,logSrc:{date:'bl'},updatedAt}`
  - `activeId`, `items[]`: `{id,vehicleId,name,cycleKm,cycleMonths,updatedAt}`
  - `reminder:{on,times[]}`, `reminderTs`, `deleted:{key:ts}`
- `R` (records): `{id,vehicleId,kind,itemId?,title,category,spec,date,km,partCost,laborCost,liters?,unitPrice?,full?,shop,memo,createdAt,updatedAt}`
- **변경 추적·병합:**
  - `stamp()`는 저장할 때 이전 스냅샷과 비교해서 바뀐 항목에 `updatedAt`을 찍고, 지운 항목은 `deleted`에 기록해요.
  - `mergeData(A,B)`는 항목 단위로 나중에 고친 쪽을 남기고, 삭제 기록(tombstone)을 반영하고, 주행 일지는 날짜별로 합쳐요.
  - 구글 드라이브 자동 동기화가 이 병합을 써요.
- **localStorage 키** (기기별 설정):
  - 푸시: `chagyebu.pushId/pushServer/pushSync`
  - 구글 드라이브: `chagyebu.gClientId/gTok/gOn/gLast/gAuto` (sessionStorage `gState/gBack`)
  - 블루링크: `chagyebu.hdId/hdVehicle/hdAuto/hdLast`
  - 백업: `chagyebu.lastBackup/backupSnooze`
- **백업:**
  - (A) 텍스트 백업/복원: 사진은 제외돼요.
  - (B) **드라이브에 백업**: `navigator.share`로 `.txt` 파일(JSON 내용)을 공유해요. 안드로이드 Chrome이 `.txt`만 공유를 허용해서 확장자를 `.txt`로 했어요. 공유가 안 되면 `.json` 다운로드로 대신해요. 7일이 지나면 홈에 백업 알림을 띄워요.

## 6. 서버 (push-server/worker.js, Cloudflare Workers)

- **푸시 알림:**
  - `POST /subscribe`, `/done`, `/unsubscribe`, `/test`, `GET /vapid`
  - 크론이 1분마다 돌면서 사용자 시간대 기준 알림 시각인지 확인해요(10분 지연까지 허용, 같은 알림 중복 방지).
  - 그날 주행거리를 입력했으면(`doneDate`) 남은 알림은 보내지 않아요.
  - **내용 없는 푸시**(VAPID JWT만)를 보내고, 알림 문구는 `sw.js`가 표시해요.
- **블루링크** (`/hd/*`, 현대 디벨로퍼스 OAuth 2.0 authorization code):
  - `GET /hd/login?id&return` → `prd.kr-ccapi.hyundai.com/api/v1/user/oauth2/authorize`
  - `GET /hd/callback` → `/api/v1/user/oauth2/token`(Basic `client_id:secret`)으로 토큰 발급 → 차량 리스트 조회 → `{return}#hd-ok|denied|error`로 돌려보내요.
  - `POST /hd/status | select | odometer | vehicle | check | disconnect`
  - 데이터 호스트: `HD_STAGE=dev`이면 `dev.kr-ccapi.hyundai.com`, `prd`이면 `prd.kr-ccapi.hyundai.com`
  - 경로 기본값은 `HD_PATHS_DEFAULT`에 있고, `HD_PATHS`(JSON)로 덮어쓸 수 있어요.
    - **확인된 경로:** `carlist`(`/api/v1/car/profile/carlist`), `odometer`(`/api/v1/car/status/{carId}/odometer` → `{odometers:[{date:'YYYYMMDD',value,unit}]}`, unit 0=ft 1=km 2=m 3=mi), `dte`
    - **추정 경로:** `contract`, 경고등 7종(`lowFuelLight`, `tirePressureLamp`, `lampWire`, `smartKeyBattery`, `washerFluid`, `breakOil`, `engineOil`), EV
  - 오류 코드: 4011은 갱신 후 한 번 더(아래 로그인 유지), 4012(휴면)는 다시 로그인, 5005는 제3자 제공 미동의, 5006은 권한 없음 등이에요. 한글 안내는 앱의 `HD_ERR`에 있어요.
  - **제3자 제공 동의(2026-12-16):** `GET /hd/agree?id&return` 이 현대 `POST {데이터 호스트}/api/v1/car-service/terms/agreement`(form: `token=Bearer …`, `state`)로 자동 제출하는 화면을 돌려줘요. 동의하면 현대가 콘솔의 **데이터 API Redirect URL** = `/hd/agreed?userId&state`(실패 시 `errCode`)로 보내고, 서버는 `rec.agreed` 를 적고 `{return}#hd-agreed | #hd-agreeerr-코드` 로 돌려보내요. **Callback URL** = `/hd/revoked`(해지 · 철회 알림, 형식 미확인 · 받은 키만 로그, `userId` 가 맞으면 `rec.revoked`). state 는 `hdagree:<state>`(TTL 600).
  - **로그인 유지(2026-12-18):** 현대 규격서 기준 접근 토큰 1시간 · 갱신 토큰 90일(갱신 응답엔 새 갱신 토큰 없음 → 그대로 씀). `expires_in` 이 7200 으로 와도 1시간 안에서 미리 갱신(`hdExpAt`). 데이터 API 가 4011(또는 errCode 없는 401)이면 **갱신해서 한 번 더** 부르고, 갱신 토큰을 현대가 거절(4xx)하거나 4012(휴면)일 때만 `need-login`. 5xx · 네트워크 오류는 일시 오류. 한 요청 안 동시 호출은 갱신 1번(`hdRefreshing`), 저장은 `hdSave`(KV 에 더 새 토큰 `tokAt` 이 있으면 덮어쓰지 않음). 예전엔 4011 을 받자마자 "다시 로그인" 으로 끝내서 앱을 다시 열 때마다 로그인이 풀렸어요.
  - KV 저장소: 푸시 구독은 `subs`, 블루링크 토큰은 `hd:<id>`, 로그인 state는 `hdstate:<state>`(TTL 600)에 저장해요. 블루링크 응답은 30분 캐시해요.
  - **매일 밤 수집(`hdDaily`, 2026-12-16):** 크론이 23:50~23:59(KST)에 `hd:` 키를 돌며 차마다 하루 한 번 odometer 를 받아 `rec.hist`(날짜→km, 최근 400일)에 보관해요. 오류면 23:59 까지 1분마다 다시, 다시 로그인 필요(`need-login`)면 그날은 멈춰요. `/hd/odometer` 는 보관함 전체를 돌려주고, 앱 `applyHdOdometers` 가 빈 날짜를 채워요(지난 날짜에 직접 넣은 값은 덮어쓰지 않음).
  - 현대 규격서 기준 누적 운행 거리 API 는 **기간 인자가 없고 지금 값(시동 끈 시점 기준)만** 줘요. 그래서 날짜별 기록은 연동한 날부터만 쌓여요.
- **설정값:**
  - GitHub Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `HD_CLIENT_SECRET`
  - GitHub Variables: `PUSH_SERVER`, `GOOGLE_CLIENT_ID`, `VAPID_SUBJECT`, `ALLOWED_ORIGIN`, `HD_CLIENT_ID`, `HD_STAGE`, `HD_PATHS`, `CF_KV_ID`(비워 두면 자동 생성)
  - Worker secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_JWK`(CI가 처음 한 번 만들어요), `HD_CLIENT_SECRET`

## 7. 현재 상태 (2026-12-14 기준)

| 항목 | 상태 |
|---|---|
| 앱 배포 (GitHub Pages, Actions) | ✅ 성공 (2026-12-07). 휴대폰 반영은 사용자 확인 대기 |
| 서버 배포 (Cloudflare) | ❌ 실패. 원인은 `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 미입력(예상된 실패) |
| 블루링크 연동 | 코드 완성, 가짜 서버 테스트만 통과. 실제 현대 서버, dev 프로젝트로 내 차 데이터가 나오는지 미확인 |
| 푸시 알림 | 코드·서명 테스트 통과. 실제 휴대폰 수신 미확인 |
| 위키미디어 사진 검색 | 가짜 응답으로만 테스트. 실제 검색 결과 미확인 |
| 구글 드라이브 자동 동기화 | 코드 완성. 사용자가 Google Cloud **프로젝트 개수 한도** 때문에 프로젝트를 못 만들어서 사용 보류 → 대신 '드라이브에 백업'(공유 방식) 사용 |

## 8. 진행 중인 결정 (다음 작업 후보)

1. **서버를 어디로 둘지 — 사용자 결정 대기**
   - 사용자는 "구글 계정 하나로 다 해결 + 파일 자동 업로드"를 원했어요.
   - 마지막으로 제안한 안은 **Google Apps Script 서버 + GitHub Actions(clasp)로 자동 업로드·재배포**예요. 사용자는 아직 "진행해"라고 하지 않았어요.
     - 자동 업로드: `clasp push` → `clasp redeploy <deploymentId>`로 웹앱 주소 고정. Secrets는 `CLASPRC_JSON`(clasp login으로 생성, PC에서 한 번 필요), 스크립트 ID, 배포 ID. script.google.com/home/usersettings에서 Apps Script API를 켜야 해요.
     - 구현할 때 주의할 점:
       - Apps Script에는 ECDSA P-256이 없어서 VAPID ES256 서명을 순수 JS(BigInt)로 구현해야 해요.
       - 웹앱은 302 리디렉션을 못 해서 블루링크 콜백 후 "차계부로 돌아가기" HTML 화면이 필요해요.
       - JSON POST는 preflight를 피하려고 `text/plain`으로 보내야 해요.
       - 1분 트리거는 무료 할당량 안에서 가능하지만 1~2분 지연이 있을 수 있어요.
       - 블루링크 Redirect URL이 Apps Script `/exec` 주소로 바뀌어요.
   - 다른 후보:
     - Deno Deploy: GitHub 연동 자동 배포, `Deno.cron`, Deno KV
     - Cloudflare 유지: Secrets 2개만 넣으면 지금 바로 동작
     - 참고로 Vercel Hobby는 크론이 하루 1회라 이 용도에 맞지 않아요.
2. **블루링크 실연동 검증**
   - 사용자가 현대 디벨로퍼스에 가입했고 개발 프로젝트를 만들 예정이에요.
   - Redirect URL을 `서버주소/hd/callback`으로 등록해야 해요.
   - 앱의 'API 점검' 결과에 따라 `HD_PATHS`를 수정해요.
   - `[5005]`가 나오면 앱의 **정보 제공 동의하기** 로 동의해요(2026-12-16 구현, 실제 현대 서버 미확인).
   - dev 프로젝트에서 테스트 차량만 나오면 상용화(prd) 신청이 필요해요.
3. 루트의 예전 사본 파일 정리 (Pages Source 확인 후)
4. 차종 목록(`CAR_MODELS`) 확장: 사용자가 차종 이름을 알려 주면 추가해요.
5. 세컨카 계획이 있어요(claude.ai 프로젝트 문서 "차량_장기계획_세컨카_GV80"). 차량 여러 대 기능은 이미 지원해요.

## 9. 지켜야 할 결정 · 제약

- **네이버·제조사 차량 사진을 대량으로 내려받거나 넣지 않아요.** 저작권과 약관 문제가 있어서 사용자에게 거절했어요. 사진은 **사용자 본인 사진** 또는 **Wikimedia Commons(출처 표시 필수)**만 써요.
- **블루링크 비공식 API**(비밀번호 저장, 앱 통신 흉내)는 쓰지 않아요. 공식 현대 디벨로퍼스만 써요. 블루링크 비밀번호는 저장하지 않아요.
- **비밀값(Client Secret, Cloudflare 토큰, VAPID 개인키, clasp 인증 정보)은 채팅·코드·로그에 남기지 않아요.** GitHub Secrets나 서버 secret에만 넣어요. CI 로그에도 출력하지 않게 돼 있어요.
- Pleos Vehicle Data API는 개인용 odometer를 주지만 **EU 데이터법 기반의 유럽 전용**으로 보여서 쓰지 않아요.
- 앱은 **빌드 도구 없는 단일 HTML**이에요. 외부 스크립트(CDN)도 쓰지 않아요(아티팩트 CSP 대응). 폰트는 Google Fonts(Noto Sans KR, Saira Semi Condensed)만 써요.
- 아티팩트 버전과 PWA 버전이 같은 파일이라, 기능을 추가할 때 `inFrame`과 `mode`(`db`/`local`) 분기를 지켜요.

## 10. 작업 방법

- **테스트:**
  - `node tests/worker.test.mjs`, `node tests/hd.test.mjs`: Node 20 이상, 의존성 없음
  - 앱: `cd app && python3 -m http.server 8765`로 띄우고 Playwright로 스모크 테스트를 해요. 외부 API(Google, Wikimedia, 현대, 서버)는 `page.route`로 가짜 응답을 넣어요.
  - 앱 JS 문법 확인: `<script>` 내용을 뽑아서 `node --check`로 확인해요.
- **배포:** main에 push하면 자동이에요. `app/**`는 앱 배포, `push-server/**`는 서버 배포가 실행돼요. 앱 배포는 서비스워커 캐시 이름을 커밋 SHA로 자동 갱신해요.
- **커밋 메시지:** 한국어로 써요. 변경 요약과 이유를 적어요.
- **가이드 갱신:** 사용자 쪽 절차가 바뀌면 `README.md`와 `깃허브_클라우드_연동_가이드.md`를 같이 고쳐요. 버튼 이름은 실제 앱 문구와 맞춰요.
