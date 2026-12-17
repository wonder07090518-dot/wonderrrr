import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isAdmin, kv, storageConfigured } from './_admin.js';
import { routeReport } from './_roadkind-routing.js';

// Animal Reporter (formerly WildNotice / RoadKind) report intake.
// Contract used by the iOS app 1.1 (App/RoadKindSubmissionService.swift):
//   POST   /api/roadkind-reports           { clientReportID, consentVersion, report, photoBase64? } -> receipt
//   GET    /api/roadkind-reports?id=&token= -> receipt (current status)
//   DELETE /api/roadkind-reports           { id, accessToken } -> { ok: true }
// Admin only (owner review workflow):
//   PATCH  /api/roadkind-reports           { id, authorityState: 'sent' | 'confirmed', note? }
// Reports are NEVER forwarded to any authority automatically. The owner gets a
// "REVIEW AND FORWARD" email and decides manually.

const OWNER_EMAIL = 'wonder07090518@gmail.com';
const RETENTION_DAYS = 90;
const RETENTION_SECONDS = RETENTION_DAYS * 24 * 60 * 60;
const MAX_PHOTO_BASE64 = 900000;
const RATE_LIMIT_PER_HOUR = 10;
const KEY = id => 'roadkind:report:' + id;
const CLIENT_KEY = clientId => 'roadkind:client:' + clientId;
const INDEX = 'roadkind:reports';

const STATUSES = new Set(['deceased', 'injured', 'illnessCluster']);
const PROVINCES = new Set(['alberta', 'britishColumbia', 'manitoba', 'newBrunswick', 'newfoundlandLabrador', 'northwestTerritories', 'novaScotia', 'nunavut', 'ontario', 'princeEdwardIsland', 'quebec', 'saskatchewan', 'yukon']);
const PLACES = new Set(['roadOrHighway', 'parkOrTrail', 'residentialOrPrivate', 'shorelineOrWater', 'buildingOrStructure', 'other']);
const ROAD_TYPES = new Set(['municipal', 'provincialHighway', 'privateProperty']);
const ANIMALS = new Set(['unknownWildlife', 'deer', 'raccoon', 'bird', 'domesticPet', 'other']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_RE = /^RK[0-9A-Z]{8,20}$/;
const TEST_RE = /\b(test|testing|do not forward)\b|测试|測試/i;

// --- injectable side effects (tests replace these; production uses real services) ---
let blobImpl = null;
async function blob() {
  if (blobImpl) return blobImpl;
  return import('@vercel/blob');
}
export function __setBlobForTests(impl) { blobImpl = impl; }

function clean(value, length) {
  return String(value ?? '').replace(/\0/g, '').trim().slice(0, length);
}

function finiteOrNull(value, min, max) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : NaN;
}

function bodyOf(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return {};
}

function queryOf(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  const params = new URL(req.url || '/', 'https://www.wonderadlab.com').searchParams;
  return Object.fromEntries(params.entries());
}

function tokenHash(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

function sameHash(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

function newReportId() {
  return 'RK' + Date.now().toString(36).toUpperCase() + randomBytes(3).toString('hex').toUpperCase();
}

export function validateReport(input) {
  const r = input && typeof input === 'object' ? input : {};
  const errors = [];
  const report = {
    id: clean(r.id, 64),
    createdAt: clean(r.createdAt, 40),
    status: clean(r.status, 32),
    provinceTerritory: clean(r.provinceTerritory, 32),
    observationPlace: clean(r.observationPlace || 'roadOrHighway', 32),
    roadType: clean(r.roadType, 32),
    animal: clean(r.animal, 32),
    city: clean(r.city, 120),
    roadName: clean(r.roadName, 160),
    intersection: clean(r.intersection, 160),
    latitude: finiteOrNull(r.latitude, -90, 90),
    longitude: finiteOrNull(r.longitude, -180, 180),
    isInTrafficLane: r.isInTrafficLane === true,
    unusualIllness: r.unusualIllness === true,
    immediateDanger: r.immediateDanger === true,
    notes: clean(r.notes, 1500)
  };
  if (!UUID_RE.test(report.id)) errors.push('report.id');
  if (!STATUSES.has(report.status)) errors.push('report.status');
  if (!PROVINCES.has(report.provinceTerritory)) errors.push('report.provinceTerritory');
  if (!PLACES.has(report.observationPlace)) errors.push('report.observationPlace');
  if (!ROAD_TYPES.has(report.roadType)) errors.push('report.roadType');
  if (!ANIMALS.has(report.animal)) errors.push('report.animal');
  if (Number.isNaN(report.latitude) || Number.isNaN(report.longitude)) errors.push('report.coordinates');
  if ((report.latitude === null) !== (report.longitude === null)) errors.push('report.coordinates');
  if (!report.city && !report.roadName && report.latitude === null) errors.push('report.location');
  return { report, errors };
}

export function decodePhoto(photoBase64) {
  if (photoBase64 === null || photoBase64 === undefined || photoBase64 === '') return { photo: null };
  if (typeof photoBase64 !== 'string' || photoBase64.length > MAX_PHOTO_BASE64) return { error: 'Photo is too large.' };
  if (!/^[A-Za-z0-9+/=\s]+$/.test(photoBase64)) return { error: 'Photo is not valid base64.' };
  const bytes = Buffer.from(photoBase64, 'base64');
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return { error: 'Photo must be a JPEG image.' };
  return { photo: bytes };
}

function receiptOf(record, accessToken) {
  const authorityState = record.authorityState || 'notYetSent';
  const state = authorityState === 'confirmed' ? 'authorityConfirmed' : authorityState === 'sent' ? 'awaitingAuthorityDelivery' : 'receivedByWildNotice';
  const messages = {
    notYetSent: 'Animal Reporter received your report. A person reviews it before anything is shared with an official contact. Nothing has been sent to any authority yet.',
    sent: 'A person reviewed your report and shared it with the suggested official contact. Animal Reporter is not an official service and cannot confirm cleanup or rescue.',
    confirmed: 'The official contact confirmed they received this report. Animal Reporter cannot confirm cleanup or rescue timing.'
  };
  return {
    id: record.id,
    submittedAt: record.submittedAt,
    expiresAt: record.expiresAt,
    state,
    authorityState,
    routeHint: record.routeHint,
    photoStored: Boolean(record.photoURL),
    accessToken,
    message: messages[authorityState] || messages.notYetSent
  };
}

async function withinRateLimit(req) {
  const address = String(req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const fingerprint = createHash('sha256').update(address + '|' + (req.headers?.['user-agent'] || '')).digest('hex').slice(0, 24);
  const key = 'roadkind:rate:' + fingerprint;
  const count = Number(await kv('incr', key));
  if (count === 1) await kv('expire', key, 3600);
  return count <= RATE_LIMIT_PER_HOUR;
}

function reviewEmailText(record) {
  const r = record.report;
  const location = [r.roadName, r.intersection, r.city].filter(Boolean).join(', ') || 'Not provided';
  const coords = r.latitude !== null && r.longitude !== null ? r.latitude.toFixed(5) + ', ' + r.longitude.toFixed(5) : 'Not provided';
  const map = r.latitude !== null && r.longitude !== null ? 'https://www.google.com/maps?q=' + r.latitude + ',' + r.longitude : 'n/a';
  const route = record.route;
  return [
    'Animal Reporter wildlife report',
    record.isTest ? '*** TEST REPORT - DO NOT FORWARD TO ANY AUTHORITY ***' : 'REVIEW AND FORWARD (manual only - nothing was sent to any authority)',
    '',
    'Report ID: ' + record.id,
    'Submitted: ' + record.submittedAt,
    'Auto-delete after: ' + record.expiresAt,
    'Suggested route: ' + record.routeHint,
    'Suggested contact(s): ' + route.primary.map(item => item.name + ' - ' + item.officialContact).join(' | '),
    route.secondary.length ? 'Also relevant: ' + route.secondary.map(item => item.name).join(' | ') : null,
    '',
    'Animal status: ' + r.status,
    'Animal type: ' + r.animal,
    'Observation place: ' + r.observationPlace,
    'Road type: ' + r.roadType,
    'Province or territory: ' + r.provinceTerritory,
    'Location: ' + location,
    'Coordinates: ' + coords,
    'Map: ' + map,
    'In a traffic lane: ' + (r.isInTrafficLane ? 'Yes' : 'No'),
    'Unusual illness or multiple animals: ' + (r.unusualIllness ? 'Yes' : 'No'),
    'Photo attached: ' + (record.photoAttached ? 'Yes' : 'No'),
    'Notes: ' + (r.notes || 'None'),
    '',
    'Consent version: ' + record.consentVersion,
    'Before forwarding: check the report is plausible and recent, remove nothing the reporter did not agree to share,',
    'and use the forwarding template in fix-1216/forwarding-process.md. Do not forward test reports.'
  ].filter(line => line !== null).join('\n');
}

async function sendEmail(payload, idempotencyKey) {
  if (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM) return false;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [OWNER_EMAIL], ...payload })
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function loadRecord(id) {
  if (!ID_RE.test(id)) return null;
  const raw = await kv('get', KEY(id));
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

// Photos live in Vercel Blob, which has no TTL. Once a day (piggy-backing on a new
// report) delete roadkind photos older than the 90-day retention window.
export async function cleanupExpiredPhotos(nowMs = Date.now()) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return 0;
  const flag = 'roadkind:photo-cleanup:' + new Date(nowMs).toISOString().slice(0, 10);
  if (await kv('get', flag)) return 0;
  await kv('set', flag, '1', 'EX', 2 * 86400);
  const { list, del } = await blob();
  const cutoff = nowMs - RETENTION_SECONDS * 1000;
  let removed = 0;
  let cursor;
  for (let page = 0; page < 10; page += 1) {
    const result = await list({ prefix: 'roadkind/', limit: 1000, cursor });
    const expired = (result.blobs || []).filter(item => Date.parse(item.uploadedAt) < cutoff).map(item => item.url);
    if (expired.length) { await del(expired); removed += expired.length; }
    if (!result.hasMore) break;
    cursor = result.cursor;
  }
  return removed;
}

async function handlePost(req, res) {
  const body = bodyOf(req);
  const clientReportID = clean(body.clientReportID, 64);
  if (!UUID_RE.test(clientReportID)) return res.status(400).json({ error: 'Missing or invalid clientReportID.' });
  const consentVersion = clean(body.consentVersion, 32);
  if (!consentVersion) return res.status(400).json({ error: 'Consent is required before sending a report.' });
  const { report, errors } = validateReport(body.report);
  if (errors.length) return res.status(400).json({ error: 'Report is missing required details: ' + errors.join(', ') });
  const { photo, error: photoError } = decodePhoto(body.photoBase64);
  if (photoError) return res.status(400).json({ error: photoError });

  // Idempotent retry: same clientReportID returns the original receipt.
  const existingId = await kv('get', CLIENT_KEY(clientReportID));
  if (existingId) {
    const existing = await loadRecord(String(existingId));
    if (existing && existing.accessToken) return res.status(200).json(receiptOf(existing, existing.accessToken));
  }
  if (!(await withinRateLimit(req))) return res.status(429).json({ error: 'Too many reports from this device. Please try again later or call the official contact directly.' });

  const id = newReportId();
  const accessToken = randomBytes(24).toString('base64url');
  const submittedAt = new Date();
  const expiresAt = new Date(submittedAt.getTime() + RETENTION_SECONDS * 1000);
  const route = routeReport(report);
  const isTest = req.headers?.['x-animal-reporter-test'] === '1' || TEST_RE.test(report.notes) || TEST_RE.test(report.roadName) || TEST_RE.test(report.intersection);

  let photoURL = null;
  let photoPath = null;
  if (photo && process.env.BLOB_READ_WRITE_TOKEN) {
    try {
      const { put } = await blob();
      const stored = await put('roadkind/' + id + '-' + randomBytes(12).toString('hex') + '.jpg', photo, { access: 'public', contentType: 'image/jpeg', addRandomSuffix: true });
      photoURL = stored.url;
      photoPath = stored.pathname || null;
    } catch {
      photoURL = null;
    }
  }

  const record = {
    id,
    clientReportID,
    consentVersion,
    submittedAt: submittedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    authorityState: 'notYetSent',
    routeHint: route.primary[0]?.id || 'local-wildlife-or-animal-service',
    route,
    report,
    isTest,
    photoURL,
    photoPath,
    photoAttached: Boolean(photo),
    // The token is the reporter's capability for status/delete. Stored only as a hash
    // plus the plaintext for idempotent replays; both expire with the record.
    tokenHash: tokenHash(accessToken),
    accessToken,
    userAgent: clean(req.headers?.['user-agent'], 80)
  };
  await kv('set', KEY(id), JSON.stringify(record), 'EX', RETENTION_SECONDS);
  await kv('set', CLIENT_KEY(clientReportID), id, 'EX', RETENTION_SECONDS);
  await kv('zadd', INDEX, submittedAt.getTime(), id);

  const subject = (isTest ? '[TEST - DO NOT FORWARD] ' : '') + '[Animal Reporter] ' + report.status + ' ' + report.animal + ' · ' + (report.city || 'Unknown city') + ' · ' + id;
  const emailPayload = { subject, text: reviewEmailText(record) };
  if (photo) emailPayload.attachments = [{ filename: id + '-wildlife.jpg', content: photo.toString('base64') }];
  record.emailSent = await sendEmail(emailPayload, 'roadkind-' + id);
  await kv('set', KEY(id), JSON.stringify(record), 'EX', RETENTION_SECONDS);

  try { await cleanupExpiredPhotos(); } catch { /* best effort */ }
  return res.status(201).json(receiptOf(record, accessToken));
}

async function authorizedRecord(id, token) {
  const record = await loadRecord(clean(id, 40));
  if (!record || !token) return null;
  return sameHash(record.tokenHash, tokenHash(token)) ? record : null;
}

async function handleGet(req, res) {
  const query = queryOf(req);
  const record = await authorizedRecord(query.id, clean(query.token, 100));
  if (!record) return res.status(404).json({ error: 'Report not found. It may have been deleted or expired after 90 days.' });
  return res.status(200).json(receiptOf(record, record.accessToken));
}

async function handleDelete(req, res) {
  const body = bodyOf(req);
  const record = await authorizedRecord(body.id, clean(body.accessToken, 100));
  if (!record) return res.status(404).json({ error: 'Report not found. It may already be deleted or expired.' });
  if (record.photoURL) {
    try { const { del } = await blob(); await del(record.photoURL); } catch { /* blob expiry job is the fallback */ }
  }
  await kv('del', KEY(record.id));
  await kv('del', CLIENT_KEY(record.clientReportID));
  await kv('zrem', INDEX, record.id);
  await sendEmail({
    subject: '[Animal Reporter] DELETED by reporter · ' + record.id,
    text: 'The reporter deleted report ' + record.id + '.\nServer copy and photo were removed.\nPlease also delete the review email for this report from the inbox and do NOT forward it.'
  }, 'roadkind-delete-' + record.id);
  return res.status(200).json({ ok: true, id: record.id });
}

async function handlePatch(req, res) {
  if (!isAdmin(req)) return res.status(401).json({ error: 'Admin only.' });
  const body = bodyOf(req);
  const record = await loadRecord(clean(body.id, 40));
  if (!record) return res.status(404).json({ error: 'Report not found.' });
  const next = clean(body.authorityState, 20);
  if (!['notYetSent', 'sent', 'confirmed'].includes(next)) return res.status(400).json({ error: 'authorityState must be notYetSent, sent or confirmed.' });
  if (record.isTest && next !== 'notYetSent') return res.status(409).json({ error: 'Test reports cannot be marked as sent to an authority.' });
  record.authorityState = next;
  record.authorityNote = clean(body.note, 500);
  record.authorityUpdatedAt = new Date().toISOString();
  const ttl = Math.max(60, Math.floor((Date.parse(record.expiresAt) - Date.now()) / 1000));
  await kv('set', KEY(record.id), JSON.stringify(record), 'EX', ttl);
  return res.status(200).json({ ok: true, id: record.id, authorityState: next });
}

export default async function roadkindReportsHandler(req, res) {
  if (!storageConfigured()) return res.status(503).json({ error: 'Animal Reporter is temporarily unable to receive reports. Please contact the official service directly.' });
  try {
    if (req.method === 'POST') return await handlePost(req, res);
    if (req.method === 'GET') return await handleGet(req, res);
    if (req.method === 'DELETE') return await handleDelete(req, res);
    if (req.method === 'PATCH') return await handlePatch(req, res);
    res.setHeader?.('Allow', 'GET, POST, DELETE, PATCH');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch {
    return res.status(500).json({ error: 'Animal Reporter could not process this request. Please try again later.' });
  }
}
