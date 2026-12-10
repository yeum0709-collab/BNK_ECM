# BNK투자증권 ECM Desk

ECM팀 주간회의 자료와 딜 현황을 한곳에서 관리하는 사내 사이트입니다.
코드는 GitHub에, 사이트는 Cloudflare Workers(+ D1 데이터베이스)에 올립니다. 명령줄(CLI) 없이 **웹 화면만으로** 설치할 수 있습니다.
발행 현황은 **매일 0시(한국시간)에 자동으로 업데이트**되고, 처음 설치하면 **과거 5년치 발행 공시를 며칠에 걸쳐 스스로 채웁니다.** 기간을 골라 불러올 필요가 없습니다.

| 탭 | 하는 일 | 데이터 |
| --- | --- | --- |
| News | 미국·국내 증시, 전일 상한가·하한가(업종별), 증시 뉴스 | Yahoo Finance, KRX, KIND, 언론사 RSS |
| 업무 현황 | RM별 딜 등록·수정, 영업/실무 진행현황 이력, Drop 딜 모아보기 | 팀원 직접 입력 |
| 발행 현황 | 신규발행(유상증자·일반공모/소액공모·CB·BW·EB), 조기상환 예정, 만기도래 | DART, SEIBRO, KRX + 직접 입력 |
| 직접 투자 | 상장·비상장 메자닌, 신기술조합 보유 현황, Put 일정, 패리티 | 직접 입력 + KRX 종가 |

탭 목록은 왼쪽 위 **BNK투자증권**에 마우스를 올리면 열립니다(휴대폰은 눌러서 열기, 키보드는 숫자 1~4).

---

## 1. 설치 (처음 한 번)

### 1-1. GitHub에 올리기
1. GitHub에서 **New repository** → 이름 `bnk-ecm-desk`, **Private** 선택 → Create.
2. 새 저장소 화면에서 **uploading an existing file** 을 누릅니다.
3. 받은 zip을 풀고, 폴더 **안의 내용 전체**(`src`, `server`, `functions`, `package.json` …)를 끌어다 놓은 뒤 **Commit changes**.
   - `node_modules`, `dist` 폴더는 올리지 않습니다(zip에도 없습니다).

### 1-2. Cloudflare에 올리기 (Worker 방식 — 지금 대시보드의 기본 화면)
1. Cloudflare 대시보드 → **Workers & Pages** → **Create application** → **From Git repository** → GitHub → `BNK_ECM` 선택.
2. **Set up your application** 화면에서:
   - Project name: **`bnk-ecm`** (저장소의 `wrangler.jsonc` 안 `name`과 같아야 합니다. 다른 이름을 쓰려면 그 파일의 `name`도 똑같이 고칩니다)
   - Build command: 비워 두거나 `npm run build` (비워 둬도 `wrangler.jsonc`가 빌드를 실행합니다)
   - Deploy command가 보이면 기본값 `npx wrangler deploy` 그대로
3. **Deploy**. 첫 배포 때 D1 데이터베이스가 **자동으로 만들어져 `DB`로 연결**됩니다. 테이블도 사이트가 처음 열릴 때 자동으로 생깁니다.
4. 자동 업데이트용 **Cron 트리거(1분마다)** 도 `wrangler.jsonc`에 들어 있어 배포와 함께 등록됩니다. Worker → **Settings → Trigger events**(또는 Triggers)에 `* * * * *` 가 보이면 정상입니다.

주소는 `bnk-ecm.<계정 하위도메인>.workers.dev` 형태입니다. 가운데 계정 하위도메인(예: 아이디)을 바꾸려면 Workers & Pages 화면의 **Your subdomain → Change**에서 바꿉니다. 같은 계정의 다른 Worker 주소도 함께 바뀌니 주의하세요.

### 1-3. (다른 방법) Pages로 올리기
대시보드에서 Pages로 만들 수 있으면 `bnk-ecm.pages.dev`처럼 계정 이름이 없는 주소가 됩니다. 이 저장소는 Pages로도 그대로 배포됩니다.
단, **Pages는 Cron(정해진 시각 자동 실행)을 지원하지 않아** 매일 0시 자동 업데이트와 과거 5년 채우기가 돌지 않습니다(화면의 ‘지금 업데이트’로만 진행). 자동 업데이트가 필요하면 1-2의 Worker 방식을 쓰세요.
- Build command `npm run build`, Build output directory `dist`
- D1은 직접 만들고(Storage & Databases → D1 → Create), 프로젝트 **Settings → Bindings → Add → D1 database**에서 Variable name **`DB`**로 연결한 뒤 다시 배포합니다.

### 1-4. API 키 등록
API 키는 GitHub가 아니라 **Cloudflare**에 넣습니다. 코드는 Cloudflare 서버에서 실행되므로 키도 그곳에 있어야 하고, GitHub 저장소에 키를 적으면 저장소를 볼 수 있는 사람 누구에게나 노출됩니다. Cloudflare의 Secret은 암호화되어 서버만 읽을 수 있고 브라우저에는 전달되지 않습니다.
Worker(또는 Pages 프로젝트) → **Settings** → **Variables and Secrets** → **Add**, 종류는 **Secret**으로 넣습니다.

| 이름 | 용도 | 발급처 |
| --- | --- | --- |
| `DART_API_KEY` | 신규발행 수집(유상증자·CB·BW·EB·소액공모, 주관사, 본사 주소, 공시 원문의 YTP·YTC) | opendart.fss.or.kr → 인증키 신청 |
| `KRX_API_KEY` | 국내 지수, 전일 상한가·하한가, 직접투자 현재가 | openapi.krx.co.kr → 인증키 신청 후 **API별 이용신청** 필요: 유가증권 일별매매정보, 코스닥 일별매매정보, 코스닥 종목기본정보, KOSPI 시리즈 일별시세정보, KOSDAQ 시리즈 일별시세정보 |
| `SEIBRO_API_KEY` | 조기상환(Put/Call) 일정, 잔여금액(발행잔액), 현재 행사가 | openplatform.seibro.or.kr → API 활용신청(법인) |
| `SITE_PASSWORD` | (선택) 팀 공용 비밀번호로 접속 제한 | 직접 정함 |
| `NEWS_FEEDS` | (선택) 뉴스 매체 바꾸기 | 예: `[{"name":"한국경제","url":"https://www.hankyung.com/feed/finance"}]` |

Worker는 키를 저장(Deploy)하면 바로 반영됩니다. Pages는 키를 넣거나 바꾼 뒤 **Deployments → 최신 배포 → Retry deployment**로 다시 배포해야 반영됩니다.
키가 없는 기능은 꺼진 상태로 표시되고, 나머지는 정상 동작합니다(예: SEIBRO 키가 없어도 직접 입력은 가능).

### 1-5. 확인
- `https://<주소>/api/health` 를 열면 테이블 목록과 키 등록 여부가 보입니다.
- 사이트 왼쪽 위 메뉴 아래쪽 **데이터 연결**에 DART · KRX · SEIBRO 불이 켜져 있으면 준비 완료입니다.

### 1-6. 접속 보호 (권장)
주소를 아는 누구나 들어올 수 없도록 둘 중 하나를 설정하세요.
- **Cloudflare Access(권장)**: Zero Trust → Access → Applications → Self-hosted → 사이트 주소 입력 → 정책에서 회사 이메일 도메인만 허용(이메일 인증번호 로그인). 무료(50명까지).
  이 경우 수정 이력에 로그인한 이메일이 남습니다.
- **간단 비밀번호**: `SITE_PASSWORD` 를 등록하면 처음 접속 시 비밀번호를 묻습니다(30일 유지).

---

## 2. 매주 쓰는 법 (주간회의)

1. **발행 현황 → 신규발행 → ‘지난주’** 를 고릅니다. 데이터는 매일 0시에 자동으로 쌓여 있으므로 불러오기 버튼이 없습니다.
   오늘 낮에 나온 공시까지 바로 보려면 위 상태 줄의 **지금 업데이트**를 누릅니다(1~2분).
2. **YTP·YTC**는 CB·BW·EB 공시 원문에서 자동으로 읽어 옵니다(빈 점 표시). 칸에 마우스를 올리면 근거 문장이 보이니 확인하고, 다르면 고칩니다.
3. 자동으로 못 가져오는 칸을 채웁니다: **주관사**(사모 건), **코스닥벤처 O/X**, 필요하면 메모.
   칸을 누르면 바로 고칠 수 있고, 주관사는 목록에서 고르거나 새로 입력하면 다음부터 모두가 고를 수 있습니다.
   **부울경 O/X**는 본사 주소에 ‘부산광역시·울산광역시·경상남도’가 있으면 O, 없으면 X로 자동 표시됩니다.
4. **보고용 복사** → 엑셀·보고서에 붙여넣기. 또는 **CSV 내려받기**.
5. **조기상환 예정**·**만기도래** 탭도 매일 자동으로 갱신됩니다(예탁원 Put/Call 일정, 상장사 사채의 잔여금액). 전액 상환·전환된 사채는 기본으로 숨기고, ‘전액 상환·전환된 사채도 보기’를 켜면 함께 보입니다.

직접 고친 칸에는 작은 점이 표시되며, 이후 자동 수집이 그 값을 덮어쓰지 않습니다.

### 자동 / 직접 입력 구분

| 칸 | 신규발행(DART) | 조기상환·만기(SEIBRO) |
| --- | --- | --- |
| 회사명·시장·공시일·발행방법 | 자동 | 자동 |
| 발행금액 | 자동(사채 권면총액, 유상증자는 자금조달 합계) | 자동 |
| 잔여금액 | 상장사 사채는 매일 자동(예탁원 발행잔액), 비상장사는 직접 | 매일 자동(발행잔액) |
| 표면이율 · YTM | 자동(표면이자율 · 만기이자율) | 자동(표면이율 · 만기보장수익률) |
| YTC · YTP | 자동(공시 원문 문장에서 읽음, 확인 권장) | 직접 |
| 만기일 · 전환가 · 리픽싱 하한 | 자동 | 자동(현재 행사가) |
| 코스닥벤처 | 직접 | 직접 |
| 부울경 | 자동(DART 본사 주소에 부산광역시·울산광역시·경상남도 포함 시 O) | 자동(KIND 지역) |
| 주관사 | 공모 건만 자동(증권신고서 인수인), 사모 건 직접 | 직접 |

> YTP·YTC는 공시마다 문구가 달라 잘못 읽을 수 있습니다. 상세 창에서 근거 문장을 볼 수 있고, 직접 고친 값은 다시 덮어쓰지 않습니다.

### 자동 업데이트는 이렇게 돕니다
- **매일 0시(한국시간)**: 최근 며칠의 DART 공시(유상증자·일반공모/소액공모·CB·BW·EB, 주관사, 본사 주소, 원문의 YTP·YTC)를 확인하고, 예탁원에서 앞으로 3주(월요일은 3개월)의 조기상환 일정과 **잔액이 남은 모든 CB·BW·EB의 잔여금액**을 다시 읽습니다. 사이트가 며칠 멈춰 있었다면 멈춘 날부터 빠짐없이 채웁니다.
- **과거 5년 채우기**: 처음 설치하면 오늘부터 거꾸로 두 달씩 5년 전까지 DART 공시를 모읍니다. DART 하루 호출 한도(약 2만 건) 안에서 나눠 하므로 **약 1주일** 걸리고, 끝나면 멈춥니다. 진행률은 발행 현황 위 상태 줄에 보입니다.
- 1분마다 할 일을 조금씩 처리합니다(무료 플랜 한도 때문). 할 일이 없으면 아무것도 하지 않습니다.
- **기록 보기**: 최근 처리 내역과 오류, 오늘 DART·SEIBRO 호출 수. **연결 점검**: DART·KRX·SEIBRO·KIND·Yahoo에 실제로 한 번씩 요청해 응답 여부와 걸린 시간을 보여 줍니다.

---

## 3. Cloudflare 무료 플랜 한도

무료 플랜은 요청 1건당 외부 호출 50회, CPU 10ms 제한이 있습니다. 이 사이트는 수집을 1분마다 조금씩 나눠 처리하도록 만들어 무료 플랜에서 동작합니다.
`Error 1102`(CPU 초과)가 자주 보이면 **Workers Paid($5/월)** 로 바꾸면 해결됩니다. 이때 환경변수 `SUBREQUEST_BUDGET=400` 을 넣으면 과거 5년 채우기가 더 빨리 끝납니다.

필요하면 Variables and Secrets에 아래 값(종류는 Text)을 넣어 조절할 수 있습니다. 넣지 않으면 기본값으로 돕니다.

| 이름 | 기본값 | 뜻 |
| --- | --- | --- |
| `BACKFILL_YEARS` | 5 | 과거 몇 년치를 채울지 |
| `DART_DAILY_LIMIT` | 18000 | 하루 DART 호출 상한(DART 한도 약 2만 건보다 조금 낮게) |
| `BACKFILL_DART_PER_DAY` | 12000 | 그중 과거 채우기에 쓸 몫(나머지는 그날 업데이트용으로 남김) |
| `SEIBRO_DAILY_LIMIT` / `BACKFILL_SEIBRO_PER_DAY` | 8000 / 4000 | SEIBRO 하루 호출 상한 / 과거분 몫 |
| `REFRESH_MAX` | 4000 | 매일 잔여금액을 다시 읽을 사채 수 상한(가까운 Put·만기 순) |
| `DART_HTTP_FALLBACK` | 켜짐 | DART가 응답하지 않을 때 http 주소로 한 번 더 시도. 끄려면 `0` |

---

## 4. 문제 해결

| 증상 | 확인할 것 |
| --- | --- |
| “D1 데이터베이스가 연결되지 않았습니다” | Worker: 첫 배포 기록에 D1 생성 줄이 있는지 / Pages: 바인딩 이름이 `DB`인지, 재배포했는지 |
| Worker 배포 실패 “name … must match” | Cloudflare의 Worker 이름과 `wrangler.jsonc`의 `name`을 같게 |
| “DART 서버 응답 없음” / “The operation was aborted” | 발행 현황 → **연결 점검**. DART(https)·DART(http) 둘 다 실패면 DART 서버가 Cloudflare에서 오는 요청에 늦게 답하는 상태입니다. 자동 수집은 몇 분 뒤 스스로 다시 시도하니 기다리면 되고, 계속 실패하면 점검 결과 화면을 캡처해 공유해 주세요 |
| 상태 줄에 “15분 넘게 진행되지 않았습니다” | Worker → Settings → Trigger events에 Cron `* * * * *` 가 있는지(없으면 `wrangler.jsonc`가 최신인지 확인 후 재배포) |
| DART 하루 사용한도 초과 | 다음 날 0시 이후 자동으로 이어서 진행. 다른 곳에서 같은 DART 키를 쓰고 있다면 `BACKFILL_DART_PER_DAY`를 낮추세요 |
| KRX 오류(401/403) | openapi.krx.co.kr 에서 각 API의 **이용신청 승인** 여부 |
| SEIBRO “리다이렉트 응답” 오류 | 인증키 승인 상태, 호출 서버 IP 제한 여부(예탁원 문의) |
| 상한가·하한가가 ‘업종 미확인’ | 새로고침(업종표를 따로 받아 오는 중) |
| 뉴스 일부 매체 실패 | 언론사 RSS 주소 변경 — `NEWS_FEEDS` 로 교체 |
| 미국 지수 ‘불러오지 못함’ | 일시적인 Yahoo 차단일 수 있음 — 잠시 후 새로고침 |

---

## 5. 개발자용

```bash
npm install
npm test                 # 파서 단위 테스트
npm run build            # dist/ 생성
npx wrangler dev --test-scheduled   # 로컬 D1로 실행, /__scheduled 로 Cron 시험 (http://localhost:8787)
npm run pages:dev        # Pages 방식으로 실행
python3 tests/mock_server.py   # 가짜 DART·KRX·SEIBRO 서버(.dev.vars.example 참고)
npm run build:demo       # 서버 없이 예시 데이터로 도는 미리보기 빌드(dist-demo/)
```

구조와 확장 규칙은 [ARCHITECTURE.md](ARCHITECTURE.md)를 보세요. 다음 단계인 **IB Table**(주관사별 막대그래프 + 딜 종류×주관사 표)은 발행 현황의 `주관사` · `구분` 값을 그대로 집계하도록 설계해 두었습니다.
