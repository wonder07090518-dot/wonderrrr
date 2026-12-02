import { randomBytes } from 'node:crypto';
const packages = { Trial: 'US$19', Standard: 'US$59', Complete: 'US$129', ChristmasPet: 'US$9', ChristmasSet: 'US$15' };
const platforms = new Set(['Amazon', 'Etsy', 'Shopify', 'Other']);
const attempts = new Map();
const windowMs = 5 * 60 * 1000;
const minSubmitMs = 3000;
const maxFormAgeMs = 7 * 24 * 60 * 60 * 1000;
const terms = 'This is an inquiry only, not a payment. If accepted, Wonder Lab will send a PayPal invoice (Goods & Services). Work starts only after payment is confirmed. Please do not use Friends & Family.';
// Historical self-tests: WL-20261117-5D3B and WL-20261201-3CA6, 5484, 10B9.
const selfTestMarker = /\bselftest\b|\binquiry-test\b|not a customer|not a real order/i;
const junkExact = new Set(['test','testing','tester','test test','abc','abcd','asdf','asdfg','qwer','qwerty','xxx','xyz','foo','bar','foobar','n/a','na','none','nil','null','dummy','sample','asdfasdf','aaa','aaaa','hello','hi','hey','ok','okay','idk','foo bar','123','1234','12345']);

export function isJunkProduct(value) {
  const normalized = String(value || '').trim().toLowerCase().replace(/[!?,'"`]+/g, '').replace(/[\s._\-]+/g, ' ').trim();
  if (!normalized) return true;
  if (junkExact.has(normalized)) return true;
  if (/^(test|testing|tester|dummy|sample|asdf|qwerty)( ?\d+)?$/.test(normalized)) return true;
  const compact = normalized.replace(/\s/g, '');
  if (compact.length >= 4 && /^(.)\1+$/.test(compact)) return true;
  return false;
}

function formStartedInvalid(value, now) {
  if (typeof value !== 'string' || !/^\d{10,16}$/.test(value.trim())) return true;
  const started = Number(value.trim());
  if (!Number.isFinite(started)) return true;
  const elapsed = now - started;
  return elapsed < minSubmitMs || elapsed > maxFormAgeMs || started > now + 60 * 1000;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Please submit the inquiry form using POST.' }); }
  let body = req.body;
  try {
    if (typeof body === 'string') body = req.headers?.['content-type']?.includes('application/x-www-form-urlencoded') ? Object.fromEntries(new URLSearchParams(body)) : JSON.parse(body);
  } catch { return res.status(400).json({ error: 'Please check the inquiry fields and try again.' }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'Please complete the inquiry form.' });
  if (body.website) return res.status(400).json({ error: 'Unable to accept this inquiry.' });
  const now = Date.now();
  if (formStartedInvalid(body.formStarted, now)) return res.status(400).json({ error: 'Please wait a moment and submit the form from the website.' });
  const limits = { email: 254, name: 100, platform: 20, package: 20, product: 500, notes: 3000, photoLink: 1000, holidayScenes: 8 };
  const data = {};
  for (const [key, max] of Object.entries(limits)) {
    if (body[key] !== undefined && typeof body[key] !== 'string') return res.status(400).json({ error: 'Please use text in the inquiry fields.' });
    data[key] = (body[key] || '').trim();
    if (data[key].length > max || (key !== 'notes' && /[\r\n\x00]/.test(data[key]))) return res.status(400).json({ error: 'A field is too long or contains invalid characters.' });
  }
  if ([data.product, data.name, data.notes].some(value => selfTestMarker.test(value)) || /@mail\.grokbot\.com$/i.test(data.email) || /^[^@]*\+inquiry-test[^@]*@/i.test(data.email)) return res.status(400).json({ error: 'Unable to accept this inquiry.' });
  if (data.holidayScenes && data.holidayScenes !== 'yes') return res.status(400).json({ error: 'Please check the inquiry fields and try again.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email) || !data.product || isJunkProduct(data.product) || !platforms.has(data.platform) || !Object.hasOwn(packages, data.package) || body.acknowledged !== 'yes') return res.status(400).json({ error: 'Please check your email, product, platform, package and inquiry acknowledgment.' });
  if (data.photoLink) {
    try { const url = new URL(data.photoLink); if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error(); }
    catch { return res.status(400).json({ error: 'Please provide a valid http or https photo link.' }); }
  }
  if (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM) return res.status(503).json({ error: 'Email is temporarily unavailable. Please email wonder07090518@gmail.com.' });
  for (const [key, time] of attempts) if (now - time >= windowMs) attempts.delete(key);
  // Vercel supplies this header. Unknown origins share one bucket: fail closed.
  const ip = String(req.headers?.['x-vercel-forwarded-for'] || req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  if (attempts.has(ip) || attempts.size >= 10000) return res.status(429).json({ error: 'Please wait five minutes before submitting again, or email the studio.' });
  attempts.set(ip, now); // Reserve before any network call, including failed attempts.
  const id = `WL-${new Date(now).toISOString().slice(0,10).replaceAll('-', '')}-${randomBytes(4).toString('hex').slice(0,4).toUpperCase()}`;
  const holiday = data.holidayScenes === 'yes' ? '是' : '否';
  const owner = `Wonder Lab 新询价：${id}\n邮箱：${data.email}\n姓名：${data.name || '未填写'}\n平台：${data.platform}\n套餐：${data.package} ${packages[data.package]}\n产品链接或名称：${data.product}\n需求：${data.notes || '未填写'}\n参考照片链接：${data.photoLink || '未填写'}\n节日场景：${holiday}\n\n${['ChristmasPet', 'ChristmasSet'].includes(data.package) ? '这是询价，不是付款。宠物肖像：接受预览并书面确认选项后，工作室发送 PayPal payment link；确认到账后才开始制作无水印文件。请勿用亲友转账付款。' : '这是询价，不是付款。若接单，工作室将通过 PayPal invoice（Goods & Services，商品与服务）收款；确认到账后才开工。请勿用亲友转账付款。'}\n客户已确认询价声明。\n\nWonder Lab`;
  const customer = `Hello${data.name ? ` ${data.name}` : ''},\n\nThank you for contacting Wonder Lab. Your inquiry reference is ${id}.\nPlatform: ${data.platform}\nSelected package: ${data.package} — ${packages[data.package]}\nHoliday or seasonal scenes: ${data.holidayScenes === 'yes' ? 'requested' : 'not requested'}\n\n${['ChristmasPet', 'ChristmasSet'].includes(data.package) ? "A person selects and retouches each portrait; AI may assist. A free watermarked preview is emailed within 24 hours after we receive a usable photo. A single unmarked high-resolution portrait is US$9; the Christmas set is US$15 for 3 portraits, a phone wallpaper and a greeting card, all digital files. Each extra pet is +US$5. After you accept the preview and confirm your option in writing, the studio sends a PayPal payment link. Work on unmarked files starts only after payment is confirmed, and final JPG or PNG files are emailed within 24 hours after payment confirmation. There is no physical shipping. This is not an instant generator. For Christmas use, send a usable photo by 22 December 2026 and complete payment by 23 December 2026 (America/Toronto). Later inquiries can still be accepted, but delivery before Christmas Day is not promised." : terms}\n\nWe will review your brief and reply by email to confirm whether we can accept the project, the scope and timing. No payment is due now. Please check your inbox and spam folder.\n\nWonder Lab\nwonder07090518@gmail.com`;
  const send = async (to, subject, text, reply_to) => {
    const response = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `${id}-${to === data.email ? 'customer' : 'studio'}` }, body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], reply_to, subject, text }) });
    if (!response.ok) throw new Error('Email delivery failed');
  };
  try { await send('wonder07090518@gmail.com', `Wonder Lab 新询价 ${id}`, owner, data.email); }
  catch { return res.status(502).json({ error: 'We could not send your inquiry. Please email wonder07090518@gmail.com before trying again.' }); }
  try { await send(data.email, `Wonder Lab inquiry received — ${id}`, customer, 'wonder07090518@gmail.com'); }
  catch { return res.status(200).json({ ok: true, id, confirmationSent: false, message: 'Your inquiry reached the studio, but your confirmation email could not be sent. Keep this reference. Do not pay now.' }); }
  return res.status(200).json({ ok: true, id, confirmationSent: true });
}
