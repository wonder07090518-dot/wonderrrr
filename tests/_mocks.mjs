// Test doubles: in-memory Upstash-style KV, captured Resend emails, fake Vercel Blob.
// Nothing here talks to the network. Any non-mocked fetch throws.
export const kvStore = new Map();
export const sentEmails = [];
export const blobOps = [];

function now() { return Date.now(); }
function live(key) {
  const item = kvStore.get(key);
  if (!item) return null;
  if (item.expiresAt && item.expiresAt <= now()) { kvStore.delete(key); return null; }
  return item;
}

function runKv(parts) {
  const [cmd, ...args] = parts;
  switch (cmd) {
    case 'get': { const item = live(args[0]); return item ? item.value : null; }
    case 'set': {
      const ex = args.indexOf('EX');
      kvStore.set(args[0], { value: args[1], expiresAt: ex > -1 ? now() + Number(args[ex + 1]) * 1000 : null });
      return 'OK';
    }
    case 'incr': { const item = live(args[0]); const value = String(Number(item?.value || 0) + 1); kvStore.set(args[0], { value, expiresAt: item?.expiresAt || null }); return Number(value); }
    case 'expire': { const item = live(args[0]); if (item) item.expiresAt = now() + Number(args[1]) * 1000; return item ? 1 : 0; }
    case 'del': return kvStore.delete(args[0]) ? 1 : 0;
    case 'zadd': { const item = live(args[0]) || { value: [], expiresAt: null }; item.value = item.value.filter(([, m]) => m !== args[2]).concat([[Number(args[1]), args[2]]]); kvStore.set(args[0], item); return 1; }
    case 'zrem': { const item = live(args[0]); if (!item) return 0; item.value = item.value.filter(([, m]) => m !== args[1]); return 1; }
    case 'zrevrange': { const item = live(args[0]); return item ? item.value.sort((a, b) => b[0] - a[0]).map(([, m]) => m) : []; }
    default: throw new Error('mock kv: unsupported ' + cmd);
  }
}

export function installMocks({ kvBase = 'https://kv.mock.local' } = {}) {
  process.env.KV_REST_API_URL = kvBase;
  process.env.KV_REST_API_TOKEN = 'mock-token';
  process.env.RESEND_API_KEY = 'mock-resend';
  process.env.MAIL_FROM = 'Wonder Ad Lab <orders@wonderadlab.com>';
  process.env.BLOB_READ_WRITE_TOKEN = 'mock-blob';
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    if (href.startsWith(kvBase)) {
      const parts = new URL(href).pathname.split('/').filter(Boolean).map(decodeURIComponent);
      const result = runKv(parts);
      return new Response(JSON.stringify({ result }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (href === 'https://api.resend.com/emails') {
      sentEmails.push({ headers: init.headers, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: 'mock-email-' + sentEmails.length }), { status: 200 });
    }
    throw new Error('Blocked unexpected network call in test: ' + href);
  };
  return {
    put: async (pathname, data, options) => { blobOps.push({ op: 'put', pathname, size: data.length, options }); return { url: 'https://blob.mock.local/' + pathname, pathname }; },
    del: async url => { blobOps.push({ op: 'del', url }); },
    list: async () => ({ blobs: [
      { url: 'https://blob.mock.local/roadkind/OLD.jpg', uploadedAt: new Date(Date.now() - 91 * 86400000).toISOString() },
      { url: 'https://blob.mock.local/roadkind/NEW.jpg', uploadedAt: new Date().toISOString() }
    ], hasMore: false })
  };
}

export function mockRes() {
  const res = { statusCode: 200, headers: {}, body: undefined };
  res.status = code => { res.statusCode = code; return res; };
  res.json = value => { res.body = value; return res; };
  res.setHeader = (k, v) => { res.headers[k] = v; };
  return res;
}

// Smallest valid-looking JPEG header + filler (enough for magic-byte check).
export const TINY_JPEG_BASE64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]).toString('base64');
