// 미리보기(데모) 전용 — 서버 없이 화면을 확인하기 위한 가상의 예시 데이터.
// 회사명·수치는 모두 지어낸 값이며 실제 공시·시세가 아니다.

const KEY = 'ecm.demo.v1';
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const add = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const now = () => new Date().toISOString();
const spark = (base, drift) => Array.from({ length: 22 }, (_, i) => +(base * (1 + drift * (i / 21) + Math.sin(i * 1.3) * 0.006)).toFixed(2));

function seed() {
  const t = today();
  const rms = [
    { id: 1, name: '김도윤', team: 'ECM팀', active: 1 },
    { id: 2, name: '박서연', team: 'ECM팀', active: 1 },
    { id: 3, name: '이준호', team: 'IB2팀', active: 1 },
  ];
  const deals = [
    { id: 1, rm_id: 1, deal_type: '사모 CB', company: '한빛소재', title: '5회차 CB', amount: 150, stage: '협의', pm: '정민재', sales_status: 'CFO 미팅 완료. 표면 1%, YTM 4% 수준 희망.\n경쟁사 1곳 제안서 제출 확인', work_status: '텀싯 초안 송부, 법무법인 검토 대기', next_action: '텀싯 회신 확인', due_date: add(t, 4), status: 'active' },
    { id: 2, rm_id: 1, deal_type: '신기술투자조합', company: '동남정밀', title: '프리IPO 조합', amount: 80, stage: '제안', pm: '최유나', sales_status: '부산 소재, 코스닥 상장 준비 중. 조합 결성 제안', work_status: 'LP 수요 조사 중 (2곳 관심)', next_action: 'LP 미팅', due_date: add(t, 12), status: 'active' },
    { id: 3, rm_id: 2, deal_type: '매출채권유동화', company: '오션테크', title: '', amount: 300, stage: '투심·승인', pm: '정민재', sales_status: '조건 합의 완료', work_status: '투심 상정 자료 작성 완료, 12/16 투심', next_action: '투심 대응', due_date: add(t, 6), status: 'active' },
    { id: 4, rm_id: 2, deal_type: '인수금융', company: '청람에너지', title: '지분 인수 브릿지', amount: 500, stage: '발굴', pm: '', sales_status: '인수 측 재무자문사 통해 문의 접수', work_status: '', next_action: 'NDA 체결', due_date: add(t, 20), status: 'active' },
    { id: 5, rm_id: 3, deal_type: '유상증자(공모)', company: '새솔바이오', title: '주주배정 후 실권주 일반공모', amount: 420, stage: '실행', pm: '최유나', sales_status: '대표주관 확정', work_status: '증권신고서 효력 발생, 청약 일정 확정', next_action: '청약 마케팅', due_date: add(t, 9), status: 'active' },
    { id: 6, rm_id: 3, deal_type: '사모 BW', company: '가람로보틱스', title: '', amount: 100, stage: '협의', pm: '정민재', sales_status: '발행사 일정 보류', work_status: '', next_action: '', due_date: null, status: 'dropped', drop_reason: '발행사가 연내 조달 계획을 철회', dropped_at: add(t, -5) },
  ].map((d) => ({ ...d, created_at: add(t, -20) + 'T01:00:00Z', created_by: '염은서', updated_at: add(t, -1) + 'T05:30:00Z', updated_by: '염은서' }));

  const iss = (o) => ({ source: 'dart', locked: '[]', hidden: 0, corrected: 0, ...o });
  const lw = (n) => add(t, -7 + n);
  const issues = [
    iss({ id: 'd1', rcept_no: null, category: 'CB', corp_name: '한빛소재', market: '코스닥', round: '4', method: '사모', rcept_dt: lw(0), amount: 10e9, remaining: 10e9, coupon: 1, ytm: 4, ytp: 3.5, maturity_date: add(t, 365 * 3), put_date: add(t, 545), conv_price: 8450, refix_floor: 5915, is_venture: 'O', is_bug: 'X', underwriter: null, memo: '' }),
    iss({ id: 'd2', category: 'CB', corp_name: '동남정밀', market: '코스닥', round: '2', method: '사모', rcept_dt: lw(1), amount: 3e9, remaining: 3e9, coupon: 0, ytm: 3, ytp: 3, maturity_date: add(t, 365 * 3), put_date: add(t, 360), conv_price: 12300, refix_floor: 8610, is_venture: 'X', is_bug: 'O', underwriter: 'BNK투자증권' }),
    iss({ id: 'd3', category: 'BW', corp_name: '누리메디', market: '코스닥', round: '3', method: '공모', rcept_dt: lw(2), amount: 25e9, remaining: 25e9, coupon: 2, ytm: 5, maturity_date: add(t, 365 * 3), put_date: add(t, 545), conv_price: 5320, is_venture: 'O', is_bug: 'X', underwriter: 'iM증권, 유진투자증권' }),
    iss({ id: 'd4', category: '유상증자', corp_name: '새솔바이오', market: '코스닥', method: '주주배정후 실권주 일반공모', rcept_dt: lw(2), amount: 42e9, is_venture: 'O', is_bug: 'X', underwriter: '한국투자증권' }),
    iss({ id: 'd5', category: '유상증자', corp_name: '대양기계', market: '유가', method: '제3자배정증자', rcept_dt: lw(3), amount: 6.5e9, is_venture: 'X', is_bug: 'O' }),
    iss({ id: 'd6', category: '일반공모', corp_name: '오션테크', market: '코스닥', method: '일반공모증자 · 소액공모', rcept_dt: lw(4), amount: 2.99e9, is_venture: 'X', is_bug: 'O', underwriter: null }),
    iss({ id: 'd7', category: 'EB', corp_name: '청람에너지', market: '유가', round: '1', method: '사모', rcept_dt: lw(4), amount: 20e9, remaining: 20e9, coupon: 0, ytm: 2, maturity_date: add(t, 365 * 5), conv_price: 41200, is_venture: 'X', is_bug: 'X' }),
    iss({ id: 's1', source: 'seibro', isin: 'KR6000000001', category: 'CB', corp_name: '가람로보틱스', market: '코스닥', round: '7', method: '사모', pay_date: add(t, -540), amount: 15e9, remaining: 9e9, coupon: 0, ytm: 3, ytp: 3, maturity_date: add(t, 555), put_date: add(t, 14), conv_price: 6120, is_venture: 'O', is_bug: 'X' }),
    iss({ id: 's2', source: 'seibro', isin: 'KR6000000002', category: 'BW', corp_name: '푸른해양', market: '코스닥', round: '5', method: '사모', pay_date: add(t, -720), amount: 8e9, remaining: 8e9, coupon: 1, ytm: 4, ytp: 4, maturity_date: add(t, 375), put_date: add(t, 41), conv_price: 3050, is_venture: 'X', is_bug: 'O' }),
    iss({ id: 's3', source: 'seibro', isin: 'KR6000000003', category: 'CB', corp_name: '다온전자', market: '코스닥', round: '11', method: '사모', pay_date: add(t, -1060), amount: 12e9, remaining: 4e9, coupon: 0, ytm: 2, maturity_date: add(t, 35), conv_price: 2210, is_venture: 'O', is_bug: 'X' }),
    iss({ id: 's4', source: 'seibro', isin: 'KR6000000004', category: 'CB', corp_name: '한결화학', market: '유가', round: '3', method: '공모', pay_date: add(t, -1080), amount: 30e9, remaining: 18.5e9, coupon: 1.5, ytm: 3.5, maturity_date: add(t, 62), conv_price: 15800, is_venture: 'X', is_bug: 'O', underwriter: 'KB증권' }),
  ].map((x) => ({ ...x, created_at: now(), updated_at: now(), updated_by: '자동' }));

  const investments = [
    { id: 1, name: '한빛소재', stock_code: '900001', listed: '상장', product: 'CB', vehicle: '고유계정', round: '3', invest_date: add(t, -400), maturity_date: add(t, 695), put_date: add(t, 145), amount: 5e9, remaining: 5e9, coupon: 0, ytm: 3, ytp: 3, conv_price: 7900, refix_floor: 5530, pm: '정민재', status: '보유', is_venture: 'O', is_bug: 'X' },
    { id: 2, name: '동남정밀', stock_code: null, listed: '비상장', product: 'RCPS', vehicle: 'BNK 동남권 신기술조합 1호', invest_date: add(t, -300), maturity_date: add(t, 1525), put_date: null, amount: 3e9, remaining: 3e9, coupon: 1, ytm: 6, conv_price: 21000, pm: '최유나', status: '보유', is_venture: 'O', is_bug: 'O' },
    { id: 3, name: '푸른해양', stock_code: '900002', listed: '상장', product: 'BW', vehicle: '고유계정', round: '5', invest_date: add(t, -720), maturity_date: add(t, 375), put_date: add(t, 41), amount: 2e9, remaining: 1.2e9, coupon: 1, ytm: 4, ytp: 4, conv_price: 3050, pm: '정민재', status: '일부회수', is_venture: 'X', is_bug: 'O' },
    { id: 4, name: '누리메디', stock_code: null, listed: '비상장', product: '신기술조합 출자', vehicle: 'BNK 바이오 신기술조합 2호', invest_date: add(t, -200), maturity_date: add(t, 1625), amount: 4e9, remaining: 4e9, pm: '최유나', status: '보유', is_venture: 'O', is_bug: 'X' },
  ].map((x) => ({ ...x, created_at: now(), updated_at: now() }));

  return {
    rms,
    deals,
    deal_log: deals.map((d, i) => ({ id: i + 1, deal_id: d.id, at: d.created_at, by: '염은서', field: 'created', value: '신규 등록' })),
    issues,
    investments,
    options: {
      deal_type: ['신기술투자조합', '매출채권유동화', '인수금융', '사모 CB', '사모 BW', '사모 EB', '공모 CB', '유상증자(공모)', '유상증자(제3자배정)', 'IPO', '블록딜'],
      stage: ['발굴', '제안', '협의', '투심·승인', '실행', '사후관리', '완료'],
      pm: ['정민재', '최유나'],
      underwriter: ['한국투자증권', 'NH투자증권', 'KB증권', '미래에셋증권', '삼성증권', '신한투자증권', '키움증권', '대신증권', '하나증권', '유안타증권', 'iM증권', '유진투자증권', 'BNK투자증권', 'DB증권', 'IBK투자증권', '교보증권', 'SK증권', '상상인증권'],
      product: ['CB', 'BW', 'EB', 'RCPS', 'CPS', '보통주', '신기술조합 출자', '기타'],
      vehicle: ['고유계정', 'BNK 동남권 신기술조합 1호', 'BNK 바이오 신기술조합 2호'],
    },
    seq: 100,
  };
}

let db = null;
function load() {
  if (db) return db;
  try {
    db = JSON.parse(localStorage.getItem(KEY)) || seed();
  } catch {
    db = seed();
  }
  return db;
}
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* 무시 */
  }
};
const nextId = () => ++db.seq;
const clone = (x) => JSON.parse(JSON.stringify(x));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function handle(method, url, body = {}) {
  load();
  await wait(120);
  const u = new URL(url, 'http://demo');
  const p = u.pathname.replace(/^\/api/, '');
  const qs = Object.fromEntries(u.searchParams);
  const seg = p.split('/').filter(Boolean);
  const res = route(method, seg, qs, body || {});
  save();
  return clone(res);
}

function rmCounts() {
  return db.rms.map((r) => ({
    ...r,
    active_count: db.deals.filter((d) => d.rm_id === r.id && d.status === 'active').length,
    dropped_count: db.deals.filter((d) => d.rm_id === r.id && d.status === 'dropped').length,
  }));
}
const withRm = (d) => ({ ...d, rm_name: db.rms.find((r) => r.id === d.rm_id)?.name || null });
const remember = (kind, v) => {
  if (!v) return;
  for (const part of String(v).split(',').map((s) => s.trim()).filter(Boolean)) if (!db.options[kind].includes(part)) db.options[kind].push(part);
};

function route(method, seg, qs, body) {
  const [a, b, c] = seg;
  const t = today();
  if (a === 'session') return { ok: true, passwordRequired: false, keys: { dart: true, krx: true, seibro: true }, db: true, today: t };
  if (a === 'summary') {
    const hold = db.investments.filter((x) => x.status !== '회수완료');
    return {
      activeDeals: db.deals.filter((d) => d.status === 'active').length,
      droppedDeals: db.deals.filter((d) => d.status === 'dropped').length,
      issuesLast7d: db.issues.filter((x) => (x.rcept_dt || '') >= add(t, -7)).length,
      holdings: hold.length,
      holdingsAmount: hold.reduce((s, x) => s + (x.remaining ?? x.amount ?? 0), 0),
    };
  }
  if (a === 'news') return news(b);
  if (a === 'options') {
    if (method === 'POST') remember(body.kind, body.name);
    return db.options;
  }
  if (a === 'rms') {
    if (method === 'POST') {
      const ex = db.rms.find((r) => r.name === body.name);
      if (ex) ex.active = 1;
      else db.rms.push({ id: nextId(), name: body.name, team: body.team || null, active: 1 });
    }
    if (method === 'PATCH') Object.assign(db.rms.find((r) => r.id === Number(b)), body);
    if (method === 'DELETE') {
      const used = db.deals.some((d) => d.rm_id === Number(b));
      if (used) db.rms.find((r) => r.id === Number(b)).active = 0;
      else db.rms = db.rms.filter((r) => r.id !== Number(b));
    }
    return rmCounts();
  }
  if (a === 'deals') {
    let by = '미리보기';
    try {
      by = localStorage.getItem('ecm.user') || by;
    } catch {
      /* 저장소 없음 */
    }
    if (!b && method === 'GET') {
      let list = db.deals;
      if (qs.rm_id) list = list.filter((d) => String(d.rm_id) === qs.rm_id);
      if (qs.status && qs.status !== 'all') list = list.filter((d) => d.status === qs.status);
      return list.map(withRm).sort((x, y) => (y.updated_at || '').localeCompare(x.updated_at || ''));
    }
    if (!b && method === 'POST') {
      const d = { ...body, id: nextId(), status: 'active', created_at: now(), created_by: by, updated_at: now(), updated_by: by };
      db.deals.push(d);
      db.deal_log.push({ id: nextId(), deal_id: d.id, at: now(), by, field: 'created', value: '신규 등록' });
      remember('deal_type', d.deal_type);
      remember('pm', d.pm);
      remember('stage', d.stage);
      return withRm(d);
    }
    const d = db.deals.find((x) => x.id === Number(b));
    if (c === 'log') return db.deal_log.filter((l) => l.deal_id === d.id).sort((x, y) => y.at.localeCompare(x.at));
    if (c === 'drop') Object.assign(d, { status: 'dropped', drop_reason: body.reason, dropped_at: now(), updated_at: now(), updated_by: by }), db.deal_log.push({ id: nextId(), deal_id: d.id, at: now(), by, field: 'drop', value: body.reason || '' });
    if (c === 'restore') Object.assign(d, { status: 'active', updated_at: now() }), db.deal_log.push({ id: nextId(), deal_id: d.id, at: now(), by, field: 'restore', value: '진행 중으로 복원' });
    if (!c && method === 'PATCH') {
      for (const k of ['sales_status', 'work_status', 'stage', 'pm']) if (body[k] !== undefined && String(body[k] || '') !== String(d[k] || '')) db.deal_log.push({ id: nextId(), deal_id: d.id, at: now(), by, field: k, value: body[k] || '(비움)' });
      Object.assign(d, body, { updated_at: now(), updated_by: by });
      remember('deal_type', d.deal_type);
      remember('pm', d.pm);
      remember('stage', d.stage);
    }
    if (!c && method === 'DELETE') db.deals = db.deals.filter((x) => x !== d);
    return withRm(d);
  }
  if (a === 'issues') {
    if (!b && method === 'GET') {
      const col = qs.view === 'put' ? (x) => x.put_date || x.call_date : qs.view === 'maturity' ? (x) => x.maturity_date : (x) => x.rcept_dt || x.pay_date;
      return db.issues
        .filter((x) => !x.hidden && (qs.view === 'new' || ['CB', 'BW', 'EB'].includes(x.category)))
        .map((x) => ({ ...x, view_date: col(x), locked: JSON.parse(x.locked || '[]') }))
        .filter((x) => x.view_date && (!qs.from || x.view_date >= qs.from) && (!qs.to || x.view_date <= qs.to))
        .sort((x, y) => (qs.view === 'new' ? y.view_date.localeCompare(x.view_date) : x.view_date.localeCompare(y.view_date)));
    }
    if (!b && method === 'POST') {
      const x = { ...body, id: `manual:${nextId()}`, source: 'manual', locked: JSON.stringify(Object.keys(body)), created_at: now(), updated_at: now() };
      db.issues.push(x);
      remember('underwriter', body.underwriter);
      return x;
    }
    const id = decodeURIComponent(b);
    const x = db.issues.find((i) => i.id === id);
    if (method === 'PATCH') {
      const locked = new Set(JSON.parse(x.locked || '[]'));
      Object.keys(body).forEach((k) => k !== 'memo' && locked.add(k));
      Object.assign(x, body, { locked: JSON.stringify([...locked]), updated_at: now() });
      remember('underwriter', body.underwriter);
    }
    if (method === 'DELETE') id.startsWith('manual:') ? (db.issues = db.issues.filter((i) => i !== x)) : (x.hidden = 1);
    return x;
  }
  if (a === 'sync') {
    const st = {
      today: t,
      keys: { dart: true, seibro: true },
      queue: { daily: 0, backfill: 214 },
      running: false,
      backfill: { start: add(t, -1826), reached: add(t, -690), done: false, pct: 38, years: 5, started: true },
      lastRunAt: new Date(Date.now() - 40000).toISOString(),
      dailyLast: t,
      lastError: null,
      usage: { dart: 6120, seibro: 1480, dartLimit: 18000 },
      db: { issues: db.issues.length, oldest: add(t, -690), open: db.issues.filter((x) => ['CB', 'BW', 'EB'].includes(x.category)).length },
      logs: [
        { at: new Date(Date.now() - 40000).toISOString(), level: 'info', msg: `DART 주요사항보고서 ${add(t, -750)}~${add(t, -691)} 확인 (58쪽)` },
        { at: new Date(Date.now() - 100000).toISOString(), level: 'info', msg: `과거 채우기: ${add(t, -750)} ~ ${add(t, -691)} 구간 시작` },
        { at: new Date(Date.now() - 9 * 3600000).toISOString(), level: 'info', msg: '일일 업데이트 시작 — 작업 1,312건' },
      ],
    };
    if (b === 'run') return { processed: 0, calls: 0, status: st };
    return st;
  }
  if (a === 'diag') {
    return {
      at: now(),
      colo: 'ICN',
      results: [
        { name: 'DART (https)', ok: true, ms: 412, msg: '정상 (미리보기 — 실제 요청 없음)' },
        { name: 'DART (http)', ok: true, ms: 388, msg: '정상 (미리보기 — 실제 요청 없음)' },
        { name: 'KRX', ok: true, ms: 205, msg: '정상 (미리보기 — 실제 요청 없음)' },
        { name: 'SEIBRO', ok: true, ms: 640, msg: '정상 (미리보기 — 실제 요청 없음)' },
        { name: 'KIND', ok: true, ms: 910, msg: '정상 (미리보기 — 실제 요청 없음)' },
        { name: 'Yahoo', ok: true, ms: 120, msg: '정상 (미리보기 — 실제 요청 없음)' },
      ],
    };
  }
  if (a === 'investments') {
    if (!b && method === 'GET') return { rows: db.investments, prices: { _date: add(t, -1).replace(/-/g, ''), 900001: [9120, 2.1], 900002: [2480, -1.4] } };
    if (!b && method === 'POST') {
      const x = { ...body, id: nextId(), created_at: now(), updated_at: now() };
      db.investments.push(x);
      remember('product', x.product);
      remember('vehicle', x.vehicle);
      remember('pm', x.pm);
      return x;
    }
    const x = db.investments.find((i) => i.id === Number(b));
    if (method === 'PATCH') Object.assign(x, body, { updated_at: now() }), remember('vehicle', x.vehicle), remember('product', x.product), remember('pm', x.pm);
    if (method === 'DELETE') db.investments = db.investments.filter((i) => i !== x);
    return x;
  }
  return { ok: true };
}

function news(kind) {
  const ts = Date.now() - 6 * 3600000;
  if (kind === 'markets')
    return {
      fetchedAt: Date.now() - 120000,
      krDate: add(today(), -1).replace(/-/g, ''),
      us: [
        ['다우존스', 47120.4, 0.42, 0.01],
        ['S&P 500', 6815.2, -0.18, 0.02],
        ['나스닥', 23310.9, -0.55, 0.025],
        ['필라델피아 반도체', 7020.1, -1.32, 0.03],
        ['VIX', 16.4, 4.1, -0.05],
        ['미 국채 10년', 4.12, 0.6, -0.01, '%'],
        ['달러/원', 1462.3, 0.21, 0.008],
        ['WTI', 61.8, -0.9, -0.03],
      ].map(([name, close, rate, drift, unit]) => ({ name, close, rate, change: unit ? 0.025 : (close * rate) / 100, spark: spark(close / (1 + drift), drift), asOf: ts, unit })),
      kr: [
        ['코스피', 4020.5, 0.62, 18.2e12],
        ['코스피 200', 548.3, 0.71, 0],
        ['코스닥', 912.4, -0.34, 9.6e12],
        ['코스닥 150', 1520.7, -0.51, 0],
      ].map(([name, close, rate, value]) => ({ name, close, rate, change: (close * rate) / 100, value, spark: spark(close * 0.97, 0.03) })),
    };
  if (kind === 'limits')
    return {
      date: add(today(), -1).replace(/-/g, ''),
      upper: [
        { sector: '의료용 물질 및 의약품 제조업', items: [{ code: '900011', name: '예시바이오A', market: '코스닥', close: 8450, rate: 29.98, value: 41e9 }, { code: '900012', name: '예시제약B', market: '코스닥', close: 3120, rate: 29.99, value: 12e9 }] },
        { sector: '특수 목적용 기계 제조업', items: [{ code: '900013', name: '예시로봇C', market: '코스닥', close: 15600, rate: 29.89, value: 88e9 }] },
        { sector: '전자부품 제조업', items: [{ code: '900014', name: '예시전자D', market: '유가', close: 2275, rate: 29.92, value: 5e9 }] },
      ],
      lower: [{ sector: '소프트웨어 개발 및 공급업', items: [{ code: '900015', name: '예시소프트E', market: '코스닥', close: 1890, rate: -29.97, value: 7e9 }] }],
    };
  if (kind === 'headlines') {
    const titles = [
      ['한국경제', '코스닥 상장사 CB 발행 늘어…리픽싱 조건 완화 영향', true],
      ['파이낸셜뉴스', '외국인 반도체 순매수 이어져…코스피 4000선 회복', false],
      ['매일경제', '연말 유상증자 몰린다…주주배정 후 실권주 일반공모 비중 확대', true],
      ['연합뉴스', '미 국채 금리 상승에 나스닥 약세 마감', false],
      ['한국경제', 'IPO 수요예측 경쟁률 고공행진…공모가 상단 초과 잇따라', true],
      ['파이낸셜뉴스', '2차전지 소재주 반등…저가 매수세 유입', false],
      ['매일경제', '메자닌 풋옵션 청구 집중 시기 도래…중소형사 자금 부담', true],
      ['연합뉴스', '원·달러 환율 1,460원대 등락', false],
    ];
    return { fetchedAt: Date.now(), failed: [], items: titles.map(([source, title, ecm], i) => ({ source, title: `[예시] ${title}`, ecm, link: '#', at: Date.now() - i * 47 * 60000 })) };
  }
  return {};
}
