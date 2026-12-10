// 데이터 파서 단위 테스트 — `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseKoDate, num, bugFromAddress, addDays } from '../server/util.js';
import { classifyReport, mapBond, mapRights, rightsCategory, underwritersFromGroups, normalizeBroker, isCorrection } from '../server/sources/dart.js';
import { limitState, stockIsin, tick, pickIndex } from '../server/sources/krx.js';
import { parseSeibroXml, looksStockLinked, corpFromBondName, roundFromBondName, mapBondStat } from '../server/sources/seibro.js';
import { parseRss, parseDate, isEcm } from '../server/sources/rss.js';
import { parseCorpList } from '../server/sources/kind.js';
import { parseYahoo } from '../server/sources/market.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));

test('날짜·숫자 정리', () => {
  assert.equal(parseKoDate('2028년 08월 16일'), '2028-08-16');
  assert.equal(parseKoDate('2028.8.6'), '2028-08-06');
  assert.equal(parseKoDate('20280816'), '2028-08-16');
  assert.equal(parseKoDate('-'), null);
  assert.equal(num('30,000,000,000'), 30000000000);
  assert.equal(num('-'), null);
  assert.equal(num('2.0'), 2);
  assert.equal(addDays('20261231', 1), '20270101');
});

test('부울경 판단', () => {
  assert.equal(bugFromAddress('부산광역시 해운대구 센텀동로 99'), 'O');
  assert.equal(bugFromAddress('경상남도 창원시 성산구'), 'O');
  assert.equal(bugFromAddress('울산광역시 남구'), 'O');
  assert.equal(bugFromAddress('경상북도 포항시'), 'X');
  assert.equal(bugFromAddress('(우)46721 부산광역시 강서구 녹산산단'), 'O');
  assert.equal(bugFromAddress('부산 해운대구 센텀중앙로'), 'O');
  assert.equal(bugFromAddress('서울특별시 강남구 테헤란로 부산빌딩'), 'X');
  assert.equal(bugFromAddress('서울특별시 영등포구'), 'X');
  assert.equal(bugFromAddress(null), null);
});

test('공시 제목 분류', () => {
  assert.equal(classifyReport('주요사항보고서(전환사채권발행결정)').kind, 'CB');
  assert.equal(classifyReport('[기재정정]주요사항보고서(신주인수권부사채권발행결정)').kind, 'BW');
  assert.equal(classifyReport('주요사항보고서(교환사채권발행결정)').kind, 'EB');
  assert.equal(classifyReport('주요사항보고서(유상증자결정)').kind, 'RIGHTS');
  assert.equal(classifyReport('주요사항보고서(유무상증자결정)').free, true);
  assert.equal(classifyReport('주요사항보고서(자기주식취득결정)'), null);
  assert.equal(classifyReport('[철회]주요사항보고서(전환사채권발행결정)'), null);
  assert.equal(isCorrection('[기재정정]주요사항보고서(전환사채권발행결정)'), true);
  assert.equal(isCorrection('주요사항보고서(전환사채권발행결정)'), false);
});

test('CB 발행결정 → 행', () => {
  const it = fx('cvbdIsDecsn.json').list[0];
  const r = mapBond('CB', it);
  assert.equal(r.category, 'CB');
  assert.equal(r.amount, 30000000000);
  assert.equal(r.coupon, 0);
  assert.equal(r.ytm, 2);
  assert.equal(r.maturity_date, '2028-08-16');
  assert.equal(r.conv_price, 15000);
  assert.equal(r.refix_floor, 10500);
  assert.equal(r.method, '사모');
  assert.equal(r.market, '유가');
  assert.equal(r.underwriter, null);
  assert.match(r.purpose, /운영 300억/);
});

test('BW·EB 발행결정 → 행', () => {
  const bw = mapBond('BW', fx('bdwtIsDecsn.json').list[0]);
  assert.equal(bw.category, 'BW');
  assert.ok(bw.conv_price > 0);
  assert.equal(bw.conv_start, '2024-09-12');
  const eb = mapBond('EB', fx('exbdIsDecsn.json').list[0]);
  assert.equal(eb.category, 'EB');
  assert.equal(eb.refix_floor, null);
});

test('유상증자 결정 → 행', () => {
  const r = mapRights(fx('piicDecsn.json').list[0]);
  assert.equal(r.amount, 7184339000);
  assert.equal(r.method, '주주우선공모증자');
  assert.equal(r.category, '유상증자');
  assert.equal(rightsCategory('일반공모증자'), '일반공모');
  assert.equal(rightsCategory('주주배정후 실권주 일반공모'), '유상증자');
  assert.equal(rightsCategory('제3자배정증자'), '유상증자');
});

test('증권신고서 인수인 → 주관사', () => {
  assert.equal(underwritersFromGroups(fx('estkRs.json').group), 'NH투자증권');
  assert.equal(normalizeBroker('엔에이치투자증권(주)'), 'NH투자증권');
  assert.equal(normalizeBroker('㈜한국투자증권'), '한국투자증권');
  assert.equal(normalizeBroker('DB금융투자(주)'), 'DB증권');
});

test('상한가·하한가 판정', () => {
  // 기준가 10,000 → 상한가 13,000
  assert.equal(limitState({ TDD_CLSPRC: '13,000', CMPPREVDD_PRC: '3,000', FLUC_RT: '30.00' }), 'upper');
  // 기준가 3,455 → 상한가 4,490 (29.96%)
  assert.equal(limitState({ TDD_CLSPRC: '4490', CMPPREVDD_PRC: '1035', FLUC_RT: '29.96' }), 'upper');
  assert.equal(limitState({ TDD_CLSPRC: '4480', CMPPREVDD_PRC: '1025', FLUC_RT: '29.67' }), null);
  // 기준가 10,000 → 하한가 7,000
  assert.equal(limitState({ TDD_CLSPRC: '7000', CMPPREVDD_PRC: '-3000', FLUC_RT: '-30.00' }), 'lower');
  assert.equal(limitState({ TDD_CLSPRC: '9500', CMPPREVDD_PRC: '-500', FLUC_RT: '-5.00' }), null);
  assert.equal(tick(1999), 1);
  assert.equal(tick(150000), 100);
});

test('지수 행 고르기', () => {
  const rows = [{ IDX_NM: '코스피', CLSPRC_IDX: '2,601.12', CMPPREVDD_IDX: '12.3', FLUC_RT: '0.48', ACC_TRDVAL: '10,000' }];
  assert.deepEqual(pickIndex(rows, ['코스피', '코스피 200']).map((x) => x.close), [2601.12]);
});

test('종목코드 → ISIN', () => {
  assert.equal(stockIsin('005930'), 'KR7005930003');
  assert.equal(stockIsin('000660'), 'KR7000660001');
  assert.equal(stockIsin('035720'), 'KR7035720002');
});

test('SEIBRO XML 파싱', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?><SeibroAPI><vector result="2"><data><result><ISIN value="KR6002221887"/><KOR_SECN_NM value="한일철강2(사모/전/풋)"/><ISSU_REMA value="3000000000"/></result></data><data><result><ISIN value="KR6079161C75"/><KOR_SECN_NM value="씨제이 씨지브이 35CB(신종)(전환/콜/후)"/></result></data></vector></SeibroAPI>`;
  const rows = parseSeibroXml(xml);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].ISIN, 'KR6002221887');
  assert.equal(rows[0].ISSU_REMA, '3000000000');
  assert.deepEqual(parseSeibroXml('<SeibroAPI><vector result="0"></vector></SeibroAPI>'), []);
  assert.throws(() => parseSeibroXml('<SeibroAPI><header><error><code value="003"/><content value="서비스 호출 중 오류"/></error></header></SeibroAPI>'), /서비스 호출/);
  assert.equal(looksStockLinked('한일철강2(사모/전/풋)'), true);
  assert.equal(looksStockLinked('씨제이 씨지브이 35CB(신종)'), true);
  assert.equal(looksStockLinked('SK해운61'), false);
  assert.equal(corpFromBondName('한일철강2(사모/전/풋)'), '한일철강');
  assert.equal(roundFromBondName('한일철강2(사모/전/풋)'), '2');
  assert.equal(corpFromBondName('씨제이 씨지브이 35CB(신종)'), '씨제이 씨지브이');
  assert.equal(roundFromBondName('씨제이 씨지브이 35CB(신종)'), '35');
  const m = mapBondStat({ KOR_SECN_NM: '한일철강2(사모/전/풋)', PARTICUL_BOND_KIND_TPCD: '1', ISSU_DT: '20240105', XPIR_DT: '20270105', FIRST_ISSU_AMT: '5000000000', ISSU_REMA: '3000000000', COUPON_RATE: '0', XPIR_GUAR_PRATE: '3', RECU_WHCD: '12', OPTION_TPCD: '9402' });
  assert.equal(m.category, 'CB');
  assert.equal(m.remaining, 3000000000);
  assert.equal(m.maturity_date, '2027-01-05');
  assert.equal(m.method, '사모');
  assert.equal(mapBondStat({ PARTICUL_BOND_KIND_TPCD: '9' }), null);
});

test('RSS 파싱', () => {
  const xml = `<rss><channel><item><title><![CDATA[코스닥 기업 CB 발행 급증]]></title><link><![CDATA[https://www.hankyung.com/article/1]]></link><pubDate>Thu, 10 Dec 2026 05:08:59 +0900</pubDate></item>
  <item><title>제일기획, 자사주 소각</title><link>https://www.fnnews.com/news/2</link><pubDate>Wed,9 Dec 2026 07:57:08 +0900</pubDate></item></channel></rss>`;
  const items = parseRss(xml, '테스트');
  assert.equal(items.length, 2);
  assert.equal(items[0].title, '코스닥 기업 CB 발행 급증');
  assert.ok(items[1].at > 0);
  assert.ok(parseDate('Wed,9 Dec 2026 07:57:08 +0900') > 0);
  assert.equal(isEcm(items[0].title), true);
  assert.equal(isEcm('CBOE 지수 상승'), false);
  assert.equal(isEcm(items[1].title), false);
});

test('KIND 상장법인목록 파싱', () => {
  const html = `<table><tr><th>회사명</th><th>종목코드</th><th>업종</th><th>주요제품</th><th>지역</th></tr>
    <tr><td>BNK금융지주</td><td style="mso-number-format:'@';">138930</td><td>기타 금융업</td><td>지주회사</td><td>부산광역시</td></tr>
    <tr><td>삼성전자</td><td>5930</td><td>통신 및 방송 장비 제조업</td><td>반도체</td><td>경기도</td></tr></table>`;
  const m = parseCorpList(html);
  assert.deepEqual(m['138930'], ['기타 금융업', '부산광역시', 'BNK금융지주']);
  assert.equal(m['005930'][1], '경기도');
});

test('Yahoo 차트 파싱', () => {
  const j = { chart: { result: [{ meta: { regularMarketPrice: 105, regularMarketTime: 1765300000 }, timestamp: [1, 2, 3], indicators: { quote: [{ close: [100, null, 100] }] } }] } };
  const r = parseYahoo(j);
  assert.equal(r.close, 105);
  assert.equal(r.change, 5);
  assert.equal(Math.round(r.rate), 5);
});

// ── 공시 원문(YTP·YTC) ─────────────────────────
import { unzip, xmlToText, extractOptionYields } from '../server/sources/dartdoc.js';

test('공시 원문 ZIP 해제와 YTP·YTC 읽기', async () => {
  const buf = new Uint8Array(readFileSync(new URL('./fixtures/document_cb.zip', import.meta.url)));
  const files = await unzip(buf);
  assert.equal(files[0].name, '20261201000001.xml');
  const text = xmlToText(new TextDecoder().decode(files[0].data));
  const y = extractOptionYields(text);
  assert.equal(y.ytp, 3.5);
  assert.equal(y.ytc, 3.0);
  assert.match(y.src, /조기상환수익률 연 3\.5%/);
});

test('YTP·YTC 문구 변형', () => {
  // 조기상환율 표만 있고 수익률은 "연 X%"로만 나오는 경우, YTC 이름이 붙은 경우, 30% 한도와 혼동 금지
  const b = `조기상환청구권(Put Option)에 관한 사항
    조기상환율은 아래 표와 같으며 이는 만기보장수익률과 동일한 연 복리 4.0%에 해당한다. 2028.06.05 106.1678%
    매도청구권(Call Option)에 관한 사항 매도청구권 행사한도: 권면총액의 30% 조기매도청구수익률(YTC)은 연 3.5%로 한다.`;
  assert.deepEqual([extractOptionYields(b).ytp, extractOptionYields(b).ytc], [4, 3.5]);
  // 옵션 문구가 없는 경우
  const c = '사채의 이율 표면이자율 1.0% 만기이자율 3.0%';
  assert.deepEqual([extractOptionYields(c).ytp, extractOptionYields(c).ytc, extractOptionYields(c).src], [null, null, null]);
  // Put만 있고 영문 표기
  const d = 'Put Option: 사채권자는 조기상환이율 연 복리 2.5%를 적용한 금액의 상환을 청구할 수 있다.';
  assert.deepEqual([extractOptionYields(d).ytp, extractOptionYields(d).ytc], [2.5, null]);
  // 앞쪽 목차 문장(수치 없음) 다음에 본문이 나오는 경우는 첫 번째 테스트에서 확인
});
