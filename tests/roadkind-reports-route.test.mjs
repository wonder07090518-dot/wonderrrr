import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { installMocks, mockRes, kvStore, sentEmails, blobOps, TINY_JPEG_BASE64 } from './_mocks.mjs';

const blobMock = installMocks();
const routeModule = await import('../api/_roadkind-reports-route.js');
const handler = routeModule.default;
routeModule.__setBlobForTests(blobMock);
const { issueSession } = await import('../api/_admin.js');

// Same JSON shape the iOS 1.1 app sends (JSONEncoder, iso8601 dates, nil optionals omitted).
function iosPayload(overrides = {}, reportOverrides = {}) {
  return {
    clientReportID: overrides.clientReportID || randomUUID().toUpperCase(),
    consentVersion: '2026-09-25',
    report: {
      id: randomUUID().toUpperCase(),
      createdAt: new Date().toISOString(),
      status: 'deceased',
      provinceTerritory: 'ontario',
      observationPlace: 'roadOrHighway',
      roadType: 'municipal',
      animal: 'unknownWildlife',
      city: '奥克维尔',
      roadName: 'TEST ROAD - DO NOT FORWARD',
      intersection: 'Automated test',
      latitude: 43.4675,
      longitude: -79.6877,
      isInTrafficLane: false,
      unusualIllness: false,
      immediateDanger: false,
      notes: 'Automated test only. Do not forward.',
      ...reportOverrides
    },
    ...('photoBase64' in overrides ? { photoBase64: overrides.photoBase64 } : {})
  };
}

async function call(method, { body, query, headers = {} } = {}) {
  const res = mockRes();
  await handler({ method, body, query, headers: { 'user-agent': 'AnimalReporter-iOS/1.1', 'x-forwarded-for': '203.0.113.' + Math.floor(Math.random() * 200), ...headers } }, res);
  return res;
}

const RECEIPT_KEYS = ['id', 'submittedAt', 'expiresAt', 'state', 'authorityState', 'routeHint', 'photoStored', 'accessToken', 'message'].sort();

test('POST: Chinese-city Oakville test report is received, routed to HSOMH, marked TEST, emailed only to owner', async () => {
  const before = sentEmails.length;
  const res = await call('POST', { body: iosPayload({ photoBase64: TINY_JPEG_BASE64 }) });
  assert.equal(res.statusCode, 201, JSON.stringify(res.body));
  const receipt = res.body;
  assert.deepEqual(Object.keys(receipt).sort(), RECEIPT_KEYS);
  assert.match(receipt.id, /^RK[0-9A-Z]{8,20}$/);
  assert.equal(receipt.state, 'receivedByWildNotice');
  assert.equal(receipt.authorityState, 'notYetSent');
  assert.equal(receipt.routeHint, 'oakville-hsomh');
  assert.equal(receipt.photoStored, true);
  const days = (Date.parse(receipt.expiresAt) - Date.parse(receipt.submittedAt)) / 86400000;
  assert.equal(Math.round(days), 90);
  assert.ok(receipt.accessToken.length >= 30);
  const mail = sentEmails[before].body;
  assert.deepEqual(mail.to, ['wonder07090518@gmail.com']);
  assert.match(mail.subject, /^\[TEST - DO NOT FORWARD\] \[Animal Reporter\]/);
  assert.match(mail.text, /TEST REPORT - DO NOT FORWARD/);
  assert.match(mail.text, /HSOMH/);
  assert.equal(mail.attachments.length, 1);
  assert.equal(sentEmails.length, before + 1);
  const stored = JSON.parse(kvStore.get('roadkind:report:' + receipt.id).value);
  assert.equal(stored.isTest, true);
});

test('POST is idempotent per clientReportID (app retry does not create a duplicate)', async () => {
  const payload = iosPayload();
  const first = await call('POST', { body: payload });
  const second = await call('POST', { body: payload });
  assert.equal(first.statusCode, 201);
  assert.equal(second.statusCode, 200);
  assert.equal(second.body.id, first.body.id);
  assert.equal(second.body.accessToken, first.body.accessToken);
});

test('GET status works with the token and rejects a wrong token', async () => {
  const { body: receipt } = await call('POST', { body: iosPayload() });
  const ok = await call('GET', { query: { id: receipt.id, token: receipt.accessToken } });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(Object.keys(ok.body).sort(), RECEIPT_KEYS);
  assert.equal(ok.body.id, receipt.id);
  const bad = await call('GET', { query: { id: receipt.id, token: 'wrong-token' } });
  assert.equal(bad.statusCode, 404);
});

test('DELETE removes the record, the photo and notifies the owner to drop the email copy', async () => {
  const { body: receipt } = await call('POST', { body: iosPayload({ photoBase64: TINY_JPEG_BASE64 }) });
  const wrong = await call('DELETE', { body: { id: receipt.id, accessToken: 'nope' } });
  assert.equal(wrong.statusCode, 404);
  const before = sentEmails.length;
  const del = await call('DELETE', { body: { id: receipt.id, accessToken: receipt.accessToken } });
  assert.equal(del.statusCode, 200);
  assert.equal(kvStore.has('roadkind:report:' + receipt.id), false);
  assert.ok(blobOps.some(op => op.op === 'del' && op.url.includes(receipt.id)));
  assert.match(sentEmails[before].body.subject, /DELETED by reporter/);
  const after = await call('GET', { query: { id: receipt.id, token: receipt.accessToken } });
  assert.equal(after.statusCode, 404);
});

test('POST validation: bad enum, missing location, non-JPEG photo, oversized photo', async () => {
  assert.equal((await call('POST', { body: iosPayload({}, { status: 'zombie' }) })).statusCode, 400);
  assert.equal((await call('POST', { body: iosPayload({}, { city: '', roadName: '', latitude: undefined, longitude: undefined }) })).statusCode, 400);
  assert.equal((await call('POST', { body: iosPayload({ photoBase64: Buffer.from('GIF89a').toString('base64') }) })).statusCode, 400);
  assert.equal((await call('POST', { body: iosPayload({ photoBase64: 'A'.repeat(900001) }) })).statusCode, 400);
  assert.equal((await call('POST', { body: { ...iosPayload(), clientReportID: 'x' } })).statusCode, 400);
});

test('rate limit: 11th report from the same device within an hour gets 429', async () => {
  const headers = { 'x-forwarded-for': '198.51.100.7' };
  let last;
  for (let i = 0; i < 11; i += 1) last = await call('POST', { body: iosPayload(), headers });
  assert.equal(last.statusCode, 429);
});

test('PATCH is admin-only and a TEST report can never be marked as sent to an authority', async () => {
  const { body: receipt } = await call('POST', { body: iosPayload() });
  assert.equal((await call('PATCH', { body: { id: receipt.id, authorityState: 'sent' } })).statusCode, 401);
  process.env.ADMIN_USERNAME = 'owner';
  process.env.ADMIN_PASSWORD = 'local-test-only';
  const cookieRes = mockRes();
  issueSession(cookieRes, 'owner');
  const cookie = cookieRes.headers['Set-Cookie'].split(';')[0];
  const blocked = await call('PATCH', { body: { id: receipt.id, authorityState: 'sent' }, headers: { cookie } });
  assert.equal(blocked.statusCode, 409);
  const real = await call('POST', { body: iosPayload({}, { roadName: 'Kerr St', intersection: '', notes: '' }) });
  const sent = await call('PATCH', { body: { id: real.body.id, authorityState: 'sent', note: 'local unit test' }, headers: { cookie } });
  assert.equal(sent.statusCode, 200);
  const status = await call('GET', { query: { id: real.body.id, token: real.body.accessToken } });
  assert.equal(status.body.state, 'awaitingAuthorityDelivery');
  assert.equal(status.body.authorityState, 'sent');
});

test('returns 503 (not a fake success) when storage is not configured', async () => {
  const saved = process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_URL;
  try {
    assert.equal((await call('POST', { body: iosPayload() })).statusCode, 503);
  } finally {
    process.env.KV_REST_API_URL = saved;
  }
});

test('daily cleanup deletes only photos older than 90 days, once per day', async () => {
  const tomorrow = Date.now() + 86400000;
  const removed = await routeModule.cleanupExpiredPhotos(tomorrow);
  assert.equal(removed, 1);
  const delOp = blobOps.filter(op => op.op === 'del').pop();
  assert.deepEqual(delOp.url, ['https://blob.mock.local/roadkind/OLD.jpg']);
  assert.equal(await routeModule.cleanupExpiredPhotos(tomorrow), 0);
});
