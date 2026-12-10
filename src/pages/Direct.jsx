import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { d8, eok, pct, n0, dDay, dDayText, toTsv, downloadCsv, EOK } from '../lib/format.js';
import ComboBox from '../components/ComboBox.jsx';
import { ChipToggle, Drawer, Empty, Field, OX, Segmented, Spinner, useConfirm } from '../components/ui.jsx';

const STATUS = ['보유', '일부회수', '회수완료'];

export default function Direct({ toast, onChanged }) {
  const [data, setData] = useState(null);
  const [options, setOptions] = useState({});
  const [status, setStatus] = useState('holding');
  const [products, setProducts] = useState([]);
  const [editing, setEditing] = useState(null);
  const [confirm, confirmNode] = useConfirm();

  const load = () =>
    api('/investments')
      .then(setData)
      .catch((e) => {
        setData({ rows: [] });
        toast(e.message, 'error');
      });
  useEffect(() => {
    load();
    api('/options').then(setOptions).catch(() => {});
  }, []);

  const rows = useMemo(() => {
    const prices = data?.prices || {};
    return (data?.rows || []).map((r) => {
      const p = r.stock_code ? prices[r.stock_code] : null;
      const price = p ? p[0] : null;
      const parity = price && r.conv_price ? (price / r.conv_price) * 100 : null;
      const base = r.remaining ?? r.amount;
      const convValue = parity && base ? (base * parity) / 100 : null;
      return { ...r, price, priceRate: p ? p[1] : null, parity, convValue };
    });
  }, [data]);

  const shown = rows.filter((r) => {
    if (status === 'holding' && r.status === '회수완료') return false;
    if (status === 'closed' && r.status !== '회수완료') return false;
    if (products.length && !products.includes(r.product)) return false;
    return true;
  });
  const productList = [...new Set(rows.map((r) => r.product).filter(Boolean))];

  const holding = rows.filter((r) => r.status !== '회수완료');
  const sumAmt = holding.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const sumRem = holding.reduce((a, r) => a + (Number(r.remaining ?? r.amount) || 0), 0);
  const putSoon = holding.filter((r) => {
    const n = dDay(r.put_date);
    return n !== null && n >= 0 && n <= 182;
  }).length;

  const cols = [
    { key: 'name', label: '종목', text: (r) => r.name },
    { key: 'listed', label: '상장', text: (r) => r.listed },
    { key: 'product', label: '상품', text: (r) => r.product },
    { key: 'vehicle', label: '투자기구', text: (r) => r.vehicle },
    { key: 'invest_date', label: '투자일', text: (r) => d8(r.invest_date) },
    { key: 'maturity_date', label: '만기', text: (r) => d8(r.maturity_date) },
    { key: 'put_date', label: '다음 Put', text: (r) => d8(r.put_date) },
    { key: 'amount', label: '투자금액(억)', text: (r) => eok(r.amount) },
    { key: 'remaining', label: '잔액(억)', text: (r) => eok(r.remaining) },
    { key: 'coupon', label: '표면', text: (r) => pct(r.coupon) },
    { key: 'ytm', label: 'YTM', text: (r) => pct(r.ytm) },
    { key: 'ytp', label: 'YTP', text: (r) => pct(r.ytp) },
    { key: 'conv_price', label: '전환가', text: (r) => n0(r.conv_price) },
    { key: 'price', label: '현재가', text: (r) => n0(r.price) },
    { key: 'parity', label: '패리티', text: (r) => (r.parity ? r.parity.toFixed(1) : '') },
    { key: 'is_venture', label: '코스닥벤처', text: (r) => r.is_venture || '' },
    { key: 'is_bug', label: '부울경', text: (r) => r.is_bug || '' },
    { key: 'pm', label: '담당', text: (r) => r.pm },
    { key: 'status', label: '상태', text: (r) => r.status },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-4 border-b border-ink pb-3">
        <h1 className="text-h2 font-semibold tracking-[-0.01em]">직접 투자</h1>
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            { value: 'holding', label: '보유 중' },
            { value: 'closed', label: '회수완료' },
            { value: 'all', label: '전체' },
          ]}
        />
        <div className="ml-auto flex gap-2">
          <button
            className="btn-quiet"
            disabled={!shown.length}
            onClick={async () => {
              await navigator.clipboard.writeText(toTsv(cols, shown));
              toast(`${shown.length}건을 복사했습니다.`);
            }}
          >
            보고용 복사
          </button>
          <button className="btn-quiet" disabled={!shown.length} onClick={() => downloadCsv('직접투자.csv', cols, shown)}>
            CSV 내려받기
          </button>
          <button className="btn-primary" onClick={() => setEditing({ status: '보유', listed: '상장', product: 'CB' })}>
            투자 건 추가
          </button>
        </div>
      </div>

      {data && (
        <div className="mb-4 grid grid-cols-2 border-l border-t border-rule bg-white md:grid-cols-4">
          <Stat label="보유 중" value={holding.length} unit="건" />
          <Stat label="투자원금 합계" value={eok(sumAmt, 0)} unit="억원" />
          <Stat label="잔액 합계" value={eok(sumRem, 0)} unit="억원" />
          <Stat label="6개월 안에 Put 도래" value={putSoon} unit="건" />
        </div>
      )}

      {productList.length > 1 && (
        <div className="mb-3">
          <ChipToggle options={productList} value={products} onChange={setProducts} />
        </div>
      )}

      {!data ? (
        <Spinner />
      ) : !shown.length ? (
        <Empty title={rows.length ? '조건에 맞는 투자 건이 없습니다' : '등록된 직접 투자 건이 없습니다'} action={!rows.length && <button className="btn-primary mt-2" onClick={() => setEditing({ status: '보유', listed: '상장', product: 'CB' })}>투자 건 추가</button>}>
          {!rows.length && '상장·비상장 메자닌, 신기술조합 출자 등을 등록하면 Put 일정과 패리티를 한눈에 볼 수 있습니다. 상장 종목은 종목코드를 넣으면 전일 종가로 패리티를 계산합니다.'}
        </Empty>
      ) : (
        <div className="overflow-x-auto border border-rule bg-white">
          <table className="tbl min-w-[1320px]">
            <thead>
              <tr>
                <th className="w-[170px]">종목</th>
                <th className="w-[96px]">상품 / 기구</th>
                <th className="w-[80px]">투자일</th>
                <th className="w-[80px]">만기</th>
                <th className="w-[96px]">다음 Put</th>
                <th className="num w-[84px]">투자금액(억)</th>
                <th className="num w-[78px]">잔액(억)</th>
                <th className="num w-[60px]">표면</th>
                <th className="num w-[60px]">YTM</th>
                <th className="num w-[60px]">YTP</th>
                <th className="num w-[78px]">전환가</th>
                <th className="num w-[78px]">현재가</th>
                <th className="num w-[64px]">패리티</th>
                <th className="w-[64px] text-center">코스닥벤처</th>
                <th className="w-[52px] text-center">부울경</th>
                <th className="w-[64px]">담당</th>
                <th className="w-[70px]">상태</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const n = dDay(r.put_date);
                return (
                  <tr key={r.id} className="cursor-pointer" onClick={() => setEditing(r)}>
                    <td>
                      <div className="font-medium">{r.name}</div>
                      <div className="text-meta text-ink-3">
                        {[r.listed, r.stock_code, r.round && `${r.round}회`].filter(Boolean).join('  ')}
                      </div>
                    </td>
                    <td>
                      <div>{r.product}</div>
                      <div className="truncate text-meta text-ink-3">{r.vehicle}</div>
                    </td>
                    <td className="tabular-nums">{d8(r.invest_date)}</td>
                    <td className="tabular-nums">{d8(r.maturity_date)}</td>
                    <td className="tabular-nums">
                      {d8(r.put_date)}
                      {n !== null && n >= 0 && n <= 182 && <div className={`text-meta ${n <= 30 ? 'text-up' : 'text-caution'}`}>{dDayText(n)}</div>}
                    </td>
                    <td className="num">{eok(r.amount)}</td>
                    <td className="num">{eok(r.remaining)}</td>
                    <td className="num">{pct(r.coupon)}</td>
                    <td className="num">{pct(r.ytm)}</td>
                    <td className="num">{pct(r.ytp)}</td>
                    <td className="num">
                      {n0(r.conv_price)}
                      {r.refix_floor ? <div className="text-meta text-ink-3">하한 {n0(r.refix_floor)}</div> : null}
                    </td>
                    <td className="num">{r.price ? n0(r.price) : <span className="text-ink-3">{r.stock_code ? '–' : ''}</span>}</td>
                    <td className={`num ${r.parity >= 100 ? 'font-semibold text-ink' : 'text-ink-2'}`}>{r.parity ? r.parity.toFixed(1) : ''}</td>
                    <td className="text-center">
                      <OX readOnly value={r.is_venture} title="코스닥벤처" />
                    </td>
                    <td className="text-center">
                      <OX readOnly value={r.is_bug} title="부울경" />
                    </td>
                    <td>{r.pm}</td>
                    <td>
                      <span className={`text-meta ${r.status === '회수완료' ? 'text-ink-3' : 'text-ink'}`}>{r.status}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data?.prices?._date && <p className="mt-2 text-meta text-ink-3">현재가는 KRX {d8(data.prices._date)} 종가 기준입니다. 패리티 = 현재가 ÷ 전환가 × 100.</p>}
      {data?.priceError && <p className="mt-2 text-meta text-ink-3">현재가를 불러오지 못했습니다: {data.priceError}</p>}

      <InvestmentDrawer
        item={editing}
        options={options}
        onClose={() => setEditing(null)}
        toast={toast}
        confirm={confirm}
        onSaved={async (msg) => {
          setEditing(null);
          await load();
          api('/options').then(setOptions);
          onChanged?.();
          toast(msg);
        }}
      />
      {confirmNode}
    </div>
  );
}

function Stat({ label, value, unit }) {
  return (
    <div className="border-b border-r border-rule px-4 py-3">
      <div className="text-meta text-ink-2">{label}</div>
      <div className="mt-0.5">
        <span className="text-fig font-semibold tabular-nums">{value}</span>
        <span className="ml-1 text-meta text-ink-2">{unit}</span>
      </div>
    </div>
  );
}

const FIELDS = [
  ['name', '종목(회사)명', 'text'],
  ['stock_code', '종목코드(상장사)', 'text'],
  ['listed', '상장 구분', 'listed'],
  ['product', '상품', 'product'],
  ['vehicle', '투자기구', 'vehicle'],
  ['round', '회차', 'text'],
  ['invest_date', '투자일', 'date'],
  ['maturity_date', '만기일', 'date'],
  ['put_date', '다음 Put 일', 'date'],
  ['call_date', 'Call 일', 'date'],
  ['amount', '투자금액(억원)', 'eok'],
  ['remaining', '잔액(억원)', 'eok'],
  ['coupon', '표면이율(%)', 'num'],
  ['ytm', 'YTM(%)', 'num'],
  ['ytp', 'YTP(%)', 'num'],
  ['ytc', 'YTC(%)', 'num'],
  ['conv_price', '전환·행사가(원)', 'num'],
  ['refix_floor', '리픽싱 하한(원)', 'num'],
  ['shares', '보유 주식수(전환 시)', 'num'],
  ['pm', '담당', 'pm'],
  ['status', '상태', 'status'],
  ['is_venture', '코스닥벤처', 'ox'],
  ['is_bug', '부울경', 'ox'],
  ['isin', '채권 표준코드(ISIN)', 'text'],
  ['memo', '메모', 'textarea'],
];

function InvestmentDrawer({ item, options, onClose, onSaved, toast, confirm }) {
  const [form, setForm] = useState({});
  const isNew = !!item && !item.id;
  useEffect(() => {
    if (!item) return;
    const f = {};
    for (const [k, , t] of FIELDS) f[k] = t === 'eok' ? (item[k] ? String(+(item[k] / EOK).toFixed(2)) : '') : item[k] ?? '';
    setForm(f);
  }, [item]);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }));

  async function save() {
    if (!String(form.name || '').trim()) return toast('종목(회사)명을 입력하세요.', 'error');
    const body = {};
    for (const [k, , t] of FIELDS) {
      const v = form[k];
      body[k] = t === 'eok' ? (v === '' ? null : Math.round(Number(String(v).replace(/,/g, '')) * EOK)) : v === '' ? null : v;
    }
    try {
      if (isNew) await api('/investments', { method: 'POST', body });
      else await api(`/investments/${item.id}`, { method: 'PATCH', body });
      onSaved(isNew ? '추가했습니다.' : '저장했습니다.');
    } catch (e) {
      toast(e.message, 'error');
    }
  }
  async function remove() {
    const ok = await confirm({ title: `${item.name}을(를) 삭제할까요?`, body: '회수가 끝난 건은 삭제 대신 상태를 ‘회수완료’로 바꾸면 기록이 남습니다.', ok: '삭제', danger: true });
    if (!ok) return;
    await api(`/investments/${item.id}`, { method: 'DELETE' });
    onSaved('삭제했습니다.');
  }

  return (
    <Drawer
      open={!!item}
      title={isNew ? '직접 투자 건 추가' : item?.name}
      onClose={onClose}
      width={620}
      footer={
        <>
          <button className="btn-primary" onClick={save}>
            저장
          </button>
          {!isNew && (
            <button className="btn-ghost ml-auto text-up" onClick={remove}>
              삭제
            </button>
          )}
        </>
      }
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        {FIELDS.map(([k, label, t]) => (
          <Field key={k} label={label} wide={t === 'textarea'}>
            {t === 'listed' ? (
              <Segmented size="sm" value={form[k] || ''} onChange={set(k)} options={['상장', '비상장']} />
            ) : t === 'status' ? (
              <Segmented size="sm" value={form[k] || '보유'} onChange={set(k)} options={STATUS} />
            ) : t === 'ox' ? (
              <Segmented size="sm" value={form[k] || ''} onChange={set(k)} options={[{ value: 'O', label: 'O' }, { value: 'X', label: 'X' }, { value: '', label: '미정' }]} />
            ) : ['product', 'vehicle', 'pm'].includes(t) ? (
              <ComboBox value={form[k] || ''} onChange={set(k)} options={options[t] || []} placeholder={t === 'vehicle' ? '예: 고유계정, ○○신기술조합' : '선택 또는 입력'} />
            ) : t === 'textarea' ? (
              <textarea className="field" rows={3} value={form[k] || ''} onChange={set(k)} />
            ) : (
              <input
                className={`field ${['eok', 'num'].includes(t) ? 'text-right tabular-nums' : ''}`}
                type={t === 'date' ? 'date' : 'text'}
                inputMode={['eok', 'num'].includes(t) ? 'decimal' : undefined}
                value={form[k] ?? ''}
                onChange={set(k)}
              />
            )}
          </Field>
        ))}
      </div>
    </Drawer>
  );
}
