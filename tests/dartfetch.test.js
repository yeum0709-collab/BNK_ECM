// DART 응답 지연 시 재시도 후 알기 쉬운 오류를 내는지
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { dartGet } from '../server/sources/dart.js';
import { Budget } from '../server/util.js';

function server(handler) {
  return new Promise((ok) => {
    const s = http.createServer(handler);
    s.listen(0, '127.0.0.1', () => ok(s));
  });
}

test('DART: 첫 요청이 멈추면 다시 시도해서 성공', async () => {
  let n = 0;
  const s = await server((req, res) => {
    n++;
    if (n === 1) return; // 응답하지 않음
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ status: '000', list: [{ rcept_no: '1' }] }));
  });
  const env = { DART_API_KEY: 'k', DART_BASE: `http://127.0.0.1:${s.address().port}`, DART_TIMEOUT_MS: '300' };
  const b = new Budget(10);
  const j = await dartGet(env, b, '/list.json', {});
  assert.equal(j.list.length, 1);
  assert.equal(b.bySrc.dart, 2);
  s.closeAllConnections();
  s.close();
});

test('DART: 계속 응답이 없으면 원인을 적은 오류', async () => {
  const s = await server(() => {});
  const env = { DART_API_KEY: 'k', DART_BASE: `http://127.0.0.1:${s.address().port}`, DART_TIMEOUT_MS: '200' };
  await assert.rejects(() => dartGet(env, new Budget(10), '/list.json', {}), /DART 서버 응답 없음/);
  s.closeAllConnections();
  s.close();
});

test('DART: 하루 한도 초과(020)는 내일 이어서 한다는 안내', async () => {
  const s = await server((req, res) => res.end(JSON.stringify({ status: '020', message: '요청 제한을 초과하였습니다.' })));
  const env = { DART_API_KEY: 'k', DART_BASE: `http://127.0.0.1:${s.address().port}` };
  await assert.rejects(() => dartGet(env, new Budget(10), '/list.json', {}), /하루 사용한도/);
  s.close();
});
