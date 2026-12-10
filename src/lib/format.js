// 화면 표기 규칙 — 금액은 억원, 날짜는 YY.MM.DD, 등락은 국내 관례(빨강 상승·파랑 하락)

export const EOK = 1e8;

/** 원 → "1,234.5" (억원) */
export function eok(v, digits = 1) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v) / EOK;
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString('ko-KR', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

/** 억원 숫자 그대로 표기 */
export function eokRaw(v, digits = 1) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('ko-KR', { maximumFractionDigits: digits }) : '';
}

export function n0(v, digits = 0) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('ko-KR', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '';
}

export function pct(v, digits = 2) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? `${n.toFixed(digits)}%` : '';
}

export function signed(v, digits = 2, suffix = '') {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '–';
  const n = Number(v);
  return `${n > 0 ? '+' : ''}${n.toLocaleString('ko-KR', { maximumFractionDigits: digits, minimumFractionDigits: digits })}${suffix}`;
}

export const tone = (v) => (Number(v) > 0 ? 'text-up' : Number(v) < 0 ? 'text-down' : 'text-ink-2');
export const arrow = (v) => (Number(v) > 0 ? '▲' : Number(v) < 0 ? '▼' : '');

/** "2026-12-10" → "26.12.10" */
export function d8(s) {
  if (!s) return '';
  const m = String(s).match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  return m ? `${m[1].slice(2)}.${m[2]}.${m[3]}` : s;
}

export function dDay(s, today = todayIso()) {
  if (!s) return null;
  const a = Date.parse(`${s.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(a)) return null;
  return Math.round((a - b) / 86400000);
}

export function dDayText(n) {
  if (n === null || n === undefined) return '';
  if (n === 0) return 'D-day';
  return n > 0 ? `D-${n}` : `D+${-n}`;
}

/** KST 기준 오늘 YYYY-MM-DD */
export function todayIso() {
  return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
}

export function addDaysIso(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const WD = ['일', '월', '화', '수', '목', '금', '토'];
export function longDate(iso = todayIso()) {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${iso.replace(/-/g, '.')} (${WD[d.getUTCDay()]})`;
}

/** 주간회의 기준: 해당 날짜가 속한 달의 몇째 주(월요일 시작) */
export function weekOfMonth(iso = todayIso()) {
  const d = new Date(`${iso}T00:00:00Z`);
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const offset = (first.getUTCDay() + 6) % 7; // 월=0
  return { month: d.getUTCMonth() + 1, week: Math.floor((d.getUTCDate() + offset - 1) / 7) + 1 };
}

/** 지난주 월~일 */
export function lastWeek(iso = todayIso()) {
  const d = new Date(`${iso}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // 월=0
  const thisMon = addDaysIso(iso, -dow);
  return { from: addDaysIso(thisMon, -7), to: addDaysIso(thisMon, -1) };
}
export function thisWeek(iso = todayIso()) {
  const d = new Date(`${iso}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  const mon = addDaysIso(iso, -dow);
  return { from: mon, to: addDaysIso(mon, 6) };
}

export function relTime(ms) {
  if (!ms) return '';
  const diff = (Date.now() - ms) / 60000;
  if (diff < 1) return '방금';
  if (diff < 60) return `${Math.floor(diff)}분 전`;
  if (diff < 60 * 24) return `${Math.floor(diff / 60)}시간 전`;
  return `${Math.floor(diff / 1440)}일 전`;
}

export function hhmm(ms) {
  if (!ms) return '';
  const d = new Date(ms + 9 * 3600000);
  return d.toISOString().slice(11, 16);
}

export function mmddhhmm(ms) {
  if (!ms) return '';
  const d = new Date(ms + 9 * 3600000).toISOString();
  return `${d.slice(5, 7)}.${d.slice(8, 10)} ${d.slice(11, 16)}`;
}

/** 표 → 탭 구분 텍스트(엑셀·한글·PPT 붙여넣기용) */
export function toTsv(columns, rows) {
  const esc = (v) => String(v ?? '').replace(/[\t\n\r]+/g, ' ');
  return [columns.map((c) => c.label).join('\t'), ...rows.map((r) => columns.map((c) => esc(c.text ? c.text(r) : r[c.key])).join('\t'))].join('\n');
}

export function downloadCsv(filename, columns, rows) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = [columns.map((c) => esc(c.label)).join(','), ...rows.map((r) => columns.map((c) => esc(c.text ? c.text(r) : r[c.key])).join(','))].join('\r\n');
  const blob = new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const dartUrl = (rceptNo) => (rceptNo ? `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${rceptNo}` : null);
