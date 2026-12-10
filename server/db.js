// D1 스키마 — 처음 요청이 들어올 때 자동으로 테이블을 만든다(콘솔 작업 불필요).
// 컬럼을 추가할 때는 MIGRATIONS 배열 끝에 ALTER 문을 추가하고 SCHEMA_VERSION을 올린다.
// ──────────────────────────────────────────────

export const SCHEMA_VERSION = 1;

const TABLES = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS cache (k TEXT PRIMARY KEY, v TEXT, at INTEGER)`,

  // 담당 RM
  `CREATE TABLE IF NOT EXISTS rms (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL UNIQUE,
     team TEXT,
     sort INTEGER DEFAULT 0,
     active INTEGER DEFAULT 1,
     created_at TEXT DEFAULT (datetime('now'))
   )`,

  // 선택 목록(딜 종류, PM, 주관사, 진행 단계, 상품, 투자기구) — 누가 새로 입력하면 여기 쌓여서 다음부터 선택 가능
  `CREATE TABLE IF NOT EXISTS options (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     kind TEXT NOT NULL,
     name TEXT NOT NULL,
     sort INTEGER DEFAULT 0,
     UNIQUE(kind, name)
   )`,

  // 업무 현황(딜)
  `CREATE TABLE IF NOT EXISTS deals (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     rm_id INTEGER,
     deal_type TEXT,
     company TEXT NOT NULL,
     title TEXT,
     amount REAL,
     stage TEXT,
     sales_status TEXT,
     pm TEXT,
     work_status TEXT,
     next_action TEXT,
     due_date TEXT,
     status TEXT DEFAULT 'active',
     drop_reason TEXT,
     dropped_at TEXT,
     created_at TEXT,
     created_by TEXT,
     updated_at TEXT,
     updated_by TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS idx_deals_rm ON deals(rm_id, status)`,

  // 딜 변경 이력(영업·실무 진행현황이 바뀔 때마다 한 줄씩)
  `CREATE TABLE IF NOT EXISTS deal_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     deal_id INTEGER NOT NULL,
     at TEXT,
     by TEXT,
     field TEXT,
     value TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS idx_deal_log ON deal_log(deal_id, at)`,

  // 발행 현황: 신규발행(DART) / 조기상환 예정·만기도래(SEIBRO) / 수기 입력을 한 테이블에 모은다
  `CREATE TABLE IF NOT EXISTS issues (
     id TEXT PRIMARY KEY,
     source TEXT,
     rcept_no TEXT,
     isin TEXT,
     category TEXT,
     corp_name TEXT,
     corp_code TEXT,
     stock_code TEXT,
     market TEXT,
     round TEXT,
     method TEXT,
     rcept_dt TEXT,
     board_date TEXT,
     pay_date TEXT,
     maturity_date TEXT,
     put_date TEXT,
     call_date TEXT,
     amount REAL,
     remaining REAL,
     coupon REAL,
     ytm REAL,
     ytc REAL,
     ytp REAL,
     conv_price REAL,
     refix_floor REAL,
     conv_start TEXT,
     conv_end TEXT,
     purpose TEXT,
     is_venture TEXT,
     is_bug TEXT,
     underwriter TEXT,
     yield_src TEXT,
     address TEXT,
     sector TEXT,
     report_nm TEXT,
     memo TEXT,
     corrected INTEGER DEFAULT 0,
     hidden INTEGER DEFAULT 0,
     locked TEXT,
     raw TEXT,
     created_at TEXT,
     updated_at TEXT,
     updated_by TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS idx_issues_rcept ON issues(rcept_dt)`,
  `CREATE INDEX IF NOT EXISTS idx_issues_mat ON issues(maturity_date)`,
  `CREATE INDEX IF NOT EXISTS idx_issues_put ON issues(put_date)`,
  `CREATE INDEX IF NOT EXISTS idx_issues_corp ON issues(corp_code, category)`,
  `CREATE INDEX IF NOT EXISTS idx_issues_isin ON issues(isin)`,

  // 기업 기본정보 캐시(DART 기업개황: 주소 → 부울경 판단)
  `CREATE TABLE IF NOT EXISTS corp_info (
     corp_code TEXT PRIMARY KEY,
     stock_code TEXT,
     name TEXT,
     address TEXT,
     induty TEXT,
     corp_cls TEXT,
     fetched_at TEXT
   )`,

  // 직접 투자
  `CREATE TABLE IF NOT EXISTS investments (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     stock_code TEXT,
     listed TEXT,
     product TEXT,
     vehicle TEXT,
     round TEXT,
     invest_date TEXT,
     maturity_date TEXT,
     put_date TEXT,
     call_date TEXT,
     amount REAL,
     remaining REAL,
     coupon REAL,
     ytm REAL,
     ytp REAL,
     ytc REAL,
     conv_price REAL,
     refix_floor REAL,
     shares REAL,
     pm TEXT,
     status TEXT DEFAULT '보유',
     is_venture TEXT,
     is_bug TEXT,
     isin TEXT,
     memo TEXT,
     created_at TEXT,
     updated_at TEXT,
     updated_by TEXT
   )`,

  // 자동 수집 할 일 목록(1분마다 조금씩 처리) — server/sync.js
  `CREATE TABLE IF NOT EXISTS tasks (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     pri INTEGER NOT NULL,
     src TEXT,
     payload TEXT NOT NULL,
     tries INTEGER DEFAULT 0,
     created_at TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_order ON tasks(pri, id)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_src ON tasks(src, pri)`,
  `CREATE TABLE IF NOT EXISTS sync_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     at TEXT,
     level TEXT,
     msg TEXT
   )`,
];

// 버전별 추가 변경(ALTER 등). index = 버전-2  (버전 2부터 사용)
const MIGRATIONS = [
  // 예: `ALTER TABLE deals ADD COLUMN priority TEXT`,
];

const SEED = {
  deal_type: [
    '신기술투자조합',
    '매출채권유동화',
    '인수금융',
    '사모 CB',
    '사모 BW',
    '사모 EB',
    '공모 CB',
    '유상증자(공모)',
    '유상증자(제3자배정)',
    'IPO',
    '블록딜',
  ],
  stage: ['발굴', '제안', '협의', '투심·승인', '실행', '사후관리', '완료'],
  underwriter: [
    '한국투자증권', 'NH투자증권', 'KB증권', '미래에셋증권', '삼성증권', '신한투자증권',
    '키움증권', '대신증권', '하나증권', '유안타증권', '한화투자증권', '교보증권', 'DB증권',
    '신영증권', 'IBK투자증권', '유진투자증권', 'iM증권', 'BNK투자증권', 'SK증권',
    '현대차증권', 'LS증권', '상상인증권', '부국증권', '한양증권', '케이프투자증권',
    '다올투자증권', '메리츠증권', '흥국증권', '코리아에셋투자증권', '우리투자증권', 'DS투자증권',
  ],
  product: ['CB', 'BW', 'EB', 'RCPS', 'CPS', '보통주', '신기술조합 출자', '기타'],
  vehicle: ['고유계정'],
};

let ready = false;

export async function ensureSchema(env) {
  if (ready) return;
  if (!env.DB) {
    throw Object.assign(new Error('D1 데이터베이스가 연결되지 않았습니다. Cloudflare Workers 설정 > Bindings에서 변수 이름 DB로 D1을 연결하세요.'), { status: 500 });
  }
  await env.DB.batch(TABLES.map((s) => env.DB.prepare(s)));

  const row = await env.DB.prepare(`SELECT v FROM meta WHERE k = 'schema_version'`).first();
  const current = row ? Number(row.v) : 0;
  if (current === 0) {
    // 최초 설치: 기본 선택 목록 채우기
    const stmts = [];
    for (const [kind, names] of Object.entries(SEED)) {
      names.forEach((name, i) =>
        stmts.push(env.DB.prepare('INSERT OR IGNORE INTO options (kind, name, sort) VALUES (?, ?, ?)').bind(kind, name, i)),
      );
    }
    stmts.push(env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('schema_version', ?)`).bind(String(SCHEMA_VERSION)));
    await env.DB.batch(stmts);
  } else if (current < SCHEMA_VERSION) {
    for (let v = current + 1; v <= SCHEMA_VERSION; v++) {
      const sql = MIGRATIONS[v - 2];
      if (sql) await env.DB.prepare(sql).run();
    }
    await env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('schema_version', ?)`).bind(String(SCHEMA_VERSION)).run();
  }
  ready = true;
}

/** options 테이블에 값이 없으면 추가(드롭다운 자동 누적) */
export async function remember(env, kind, name) {
  const v = name && String(name).trim();
  if (!v) return;
  await env.DB.prepare('INSERT OR IGNORE INTO options (kind, name, sort) VALUES (?, ?, 999)').bind(kind, v).run();
}

/** 쉼표로 여러 값(공동주관 등)을 받은 경우 각각 저장 */
export async function rememberMany(env, kind, text) {
  if (!text) return;
  for (const part of String(text).split(/[,/]/)) await remember(env, kind, part.trim());
}
