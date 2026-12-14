// Offline tests: a local HTTP server stands in for api.camly.ai.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Camly, CamlyError, verifyWebhook } from '../index.js';

const seen = [];
let server; let camly; let balanceCalls = 0;

before(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
      const send = (code, obj, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
      if (req.url === '/v1/runs') return send(200, { id: 'run_1', result: { flagged: true } });
      if (req.url === '/v1/balance') { balanceCalls += 1; return balanceCalls === 1 ? send(429, { error: { code: 'rate_limited' } }, { 'Retry-After': '0' }) : send(200, { balance_eur: '5' }); }
      if (req.url.startsWith('/v1/incidents')) return send(200, { object: 'list', data: [] });
      return send(404, { error: { type: 'invalid_request_error', code: 'not_found', message: 'No.', request_id: 'req_1' } });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  camly = new Camly({ apiKey: 'cmly_sk_test_x', baseUrl: `http://127.0.0.1:${server.address().port}` });
});
after(() => server.close());

test('check sends the config and the picture as base64', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'camly-'));
  const file = join(dir, 'a.jpg');
  await writeFile(file, Buffer.from([0xff, 0xd8, 0x6a, 0x70, 0x65, 0x67]));
  const run = await camly.check(file, 'Is the door open?');
  assert.equal(run.result.flagged, true);
  const last = seen.at(-1);
  assert.equal(last.auth, 'Bearer cmly_sk_test_x');
  assert.deepEqual(last.body, { config: { type: 'event', question: 'Is the door open?' }, image: '/9hqcGVn' });
});

test('rate limits are retried', async () => {
  assert.deepEqual(await camly.balance(), { balance_eur: '5' });
});

test('params and errors', async () => {
  await camly.incidents.list({ status: 'open', camera: undefined });
  assert.equal(seen.at(-1).url, '/v1/incidents?status=open');
  await assert.rejects(camly.request('POST', '/v1/nope', { json: {} }), (e) => e instanceof CamlyError && e.status === 404 && e.code === 'not_found');
});

test('verifyWebhook', () => {
  const body = '{"type":"incident.opened"}'; const secret = 'whsec_1'; const t = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  assert.equal(verifyWebhook(body, `t=${t},v1=${sig}`, secret).type, 'incident.opened');
  assert.throws(() => verifyWebhook(body, `t=${t},v1=${'0'.repeat(64)}`, secret));
  assert.throws(() => verifyWebhook(body, `t=${t - 1000},v1=${sig}`, secret));
});
