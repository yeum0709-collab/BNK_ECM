// 증시 뉴스 RSS. 목록은 환경변수 NEWS_FEEDS(JSON)로 바꿀 수 있다.
//   예) [{"name":"한국경제","url":"https://www.hankyung.com/feed/finance"}]
// ──────────────────────────────────────────────
import { fetchT, UA } from '../util.js';

export const DEFAULT_FEEDS = [
  { name: '한국경제', url: 'https://www.hankyung.com/feed/finance' },
  { name: '매일경제', url: 'https://www.mk.co.kr/rss/50200011/' },
  { name: '파이낸셜뉴스', url: 'https://www.fnnews.com/rss/r20/fn_realnews_stock.xml' },
  { name: '연합뉴스', url: 'https://www.yna.co.kr/rss/market.xml' },
];

// ECM 업무와 관련된 키워드(목록에서 강조 표시)
export const ECM_KEYWORDS = [
  '유상증자', '전환사채', 'CB', 'BW', '신주인수권', '교환사채', 'EB', '메자닌', 'IPO', '상장',
  '공모', '수요예측', '블록딜', '주관', '리픽싱', '풋옵션', '조기상환', '증권신고서', '소액공모', '자금조달',
];

export function feedsFromEnv(env) {
  try {
    if (env.NEWS_FEEDS) return JSON.parse(env.NEWS_FEEDS);
  } catch {
    /* 형식 오류 시 기본값 */
  }
  return DEFAULT_FEEDS;
}

export async function fetchFeed(budget, feed) {
  budget?.take();
  const res = await fetchT(feed.url, { headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml' } }, 10000);
  if (!res.ok) throw new Error(`${feed.name} HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buf);
  const enc = (text.slice(0, 200).match(/encoding="([^"]+)"/i) || [])[1];
  if (enc && !/utf-?8/i.test(enc)) {
    try {
      text = new TextDecoder(enc.toLowerCase()).decode(buf);
    } catch {
      /* 그대로 사용 */
    }
  }
  return parseRss(text, feed.name);
}

const unCdata = (s) => (s || '').replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '');
const decode = (s) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
    .trim();

export function parseRss(xml, source) {
  const items = [];
  for (const m of xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)) {
    const body = m[1];
    const get = (tag) => {
      const mm = body.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      return mm ? decode(unCdata(mm[1])) : '';
    };
    const title = get('title');
    const link = get('link') || get('guid');
    const date = parseDate(get('pubDate') || get('dc:date'));
    if (title && link) items.push({ title, link, source, at: date });
  }
  return items;
}

/** "Wed,9 Dec 2026 07:57:08 +0900" 같은 변형도 처리 */
export function parseDate(s) {
  if (!s) return null;
  let t = s.replace(/^([A-Za-z]{3}),(\S)/, '$1, $2');
  let d = Date.parse(t);
  if (!Number.isNaN(d)) return d;
  const m = s.match(/(\d{4})[-.](\d{2})[-.](\d{2})[ T](\d{2}):(\d{2})/);
  if (m) return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`);
  return null;
}

export function isEcm(title) {
  return ECM_KEYWORDS.some((k) => (/^[A-Z]+$/.test(k) ? new RegExp(`(^|[^A-Za-z])${k}([^A-Za-z]|$)`).test(title) : title.includes(k)));
}
