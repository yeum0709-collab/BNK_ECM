# 구조와 확장 규칙

코드를 고치기 전에 이 문서를 먼저 읽습니다. 새 기능은 아래 규칙 안에서 추가합니다.

## 폴더

```
src/                 화면(React + Vite + Tailwind)
  tabs.js            탭 목록 — 새 탭은 여기에 한 줄 + pages/ 에 화면
  pages/             News, Work(업무 현황), Issuance(발행 현황), Direct(직접 투자)
  components/        Masthead(탭 메뉴), ComboBox(고르거나 새로 입력), ui, SyncPanel(자동 업데이트 상태 줄)
  lib/               api(서버 호출), format(억원·날짜 표기), demo(미리보기 데이터)
functions/api/[[path]].js   Pages로 배포할 때의 입구 → server/router.js
server/worker.js     Workers로 배포할 때의 입구(wrangler.jsonc) → server/router.js, Cron → server/sync.js
server/
  router.js          /api/* 경로 표 — 새 API는 ROUTES에 한 줄
  db.js              D1 스키마(자동 생성), 기본 선택목록, 마이그레이션
  issues.js          발행 현황 저장 규칙(자동값 vs 직접 수정값)
  sync.js            자동 수집 엔진(매일 0시 업데이트 + 과거 5년 채우기, D1 tasks 테이블 큐)
  routes/            화면별 처리 함수
  sources/           외부 데이터 한 곳당 한 파일(dart, dartdoc(공시 원문 YTP·YTC), krx, kind, seibro, market, rss)
tests/               파서 단위 테스트, 가짜 API 서버
```

## 깨면 안 되는 약속

1. **금액 단위**: DB의 `issues.amount/remaining`, `investments.amount/remaining` 은 **원**. 화면 입력·표시는 **억원**. `deals.amount` 는 처음부터 **억원**.
2. **날짜**: DB는 `YYYY-MM-DD`. 화면은 `YY.MM.DD`.
3. **직접 수정 잠금**: 화면에서 고친 칸은 `issues.locked`(JSON 배열)에 들어가고 자동 수집이 덮어쓰지 않는다. 자동 수집은 빈 값으로 기존 값을 지우지 않는다(`upsertAuto`).
4. **정정공시**: 같은 발행 건(같은 회사·종류·회차)은 한 행으로 합친다. 더 오래된 접수번호가 최신 정정을 덮어쓰지 않으며, 공시일은 최초 공시일을 유지한다.
5. **외부 호출 예산**: 외부 fetch는 반드시 `budget.take(n, 출처)` 를 거친다(무료 플랜 50회, 출처별 하루 사용량은 meta `usage:<출처>:<날짜>`). CPU를 많이 쓰는 작업(공시 원문 해제, KIND 상장법인목록)은 `sync.js` 의 `HEAVY` 에 넣어 무료 플랜에서는 한 회차에 하나만 돈다(CPU 10ms).
6. **작업 단위는 재실행돼도 안전해야 한다**: 완료 표시(tasks 삭제)와 후속 작업 등록은 한 batch로 처리하지만, 그 전에 끊기면 같은 단위가 다시 실행된다.
7. **키가 없어도 사이트는 돈다**: 키가 없는 기능만 꺼지고, 직접 입력은 항상 가능.
8. **선택 목록 누적**: 딜 종류·PM·단계·주관사·상품·투자기구는 저장 시 `options` 테이블에 쌓여 다음부터 모두가 고를 수 있다(`remember`).
9. **자동 수집 순서**: `tasks.pri` 0~3은 그날 업데이트, 5~7은 과거 채우기. 과거분은 하루 몫(`BACKFILL_*_PER_DAY`)을 넘으면 멈추고, 그날 업데이트는 전체 한도까지 돈다. 세 번 실패한 작업은 기록을 남기고 버린다.

## 확장 방법

| 하려는 일 | 할 곳 |
| --- | --- |
| 새 탭 | `src/tabs.js` 한 줄 + `src/pages/새탭.jsx` |
| 새 API | `server/router.js` ROUTES 한 줄 + `server/routes/*.js` 함수 |
| 새 데이터 출처 | `server/sources/<이름>.js` 새 파일(키는 env, 호출은 budget 경유, 파서는 순수 함수로 분리해 테스트) |
| 새 수집 작업 | `server/sync.js` 의 `TASKS`(작업 함수) + `seedDaily`/`seedBackfill`(언제 넣을지) |
| 컬럼 추가 | `server/db.js` 의 `MIGRATIONS` 끝에 `ALTER TABLE …` 추가, `SCHEMA_VERSION` +1 (+ `ISSUE_COLS` 등) |
| 색·글꼴 | `tailwind.config.js` 토큰만 수정 |

## 다음 단계: IB Table

- 데이터: `issues` 의 `underwriter`(쉼표로 여러 곳) × `category`(또는 별도 딜 종류) × `amount`.
- 집계: 주관사 이름을 쉼표로 나눠 각각 1건으로 세고, 공동주관은 금액을 균등 배분할지(리그테이블 방식) 전액 인정할지 결정 필요.
- 화면: 위 막대그래프(주관사별 건수/금액), 아래 표(가로 = 딜 종류, 세로 = 주관사).
- 서버: `GET /api/ib-table?from&to&basis=count|amount` 하나로 충분.
