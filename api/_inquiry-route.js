import { randomBytes } from 'node:crypto';
// Legacy package values stay accepted so forms still open in old tabs keep working.
const packages = { Trial: 'US$19', Standard: 'US$59', Complete: 'US$129', ChristmasPet: 'US$9', ChristmasSet: 'US$15' };
// Request types from the holiday homepage form: [Chinese label, English label]. No prices.
const services = { Portrait: ['画像与头像', 'Portraits & avatars'], Design: ['设计', 'Design'], ProductImages: ['商品图', 'Product images'], Documents: ['文档与文字', 'Documents & writing'], Other: ['其他 / 还不确定', 'Something else / not sure yet'] };
const platforms = new Set(['Amazon', 'Etsy', 'Shopify', 'Other']);
const attempts = new Map();
const windowMs = 5 * 60 * 1000;
const minSubmitMs = 3000;
const maxFormAgeMs = 7 * 24 * 60 * 60 * 1000;
const terms = 'This is an inquiry only, not a payment. We will reply by email to confirm the details and timing.';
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
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email) || !data.product || isJunkProduct(data.product) || !platforms.has(data.platform) || !(Object.hasOwn(packages, data.package) || Object.hasOwn(services, data.package)) || body.acknowledged !== 'yes') return res.status(400).json({ error: 'Please check your email, product, platform, package and inquiry acknowledgment.' });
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
  const service = services[data.package];
  const choice = service ? `想做什么：${service[0]}（${data.package}）` : `平台：${data.platform}\n套餐：${data.package} ${packages[data.package]}`;
  const owner = `Wonder Lab 新询价：${id}\n邮箱：${data.email}\n姓名：${data.name || '未填写'}\n${choice}\n${service ? '简单描述' : '产品链接或名称'}：${data.product}\n需求：${data.notes || '未填写'}\n参考照片链接：${data.photoLink || '未填写'}\n节日场景：${holiday}\n\n这是询价，不是付款。请通过邮件回复客户，确认需求和时间。\n客户已确认询价声明。\n\nWonder Lab`;
  const customer = service
    ? `你好${data.name ? ` ${data.name}` : ''}，\n\n感谢联系 Wonder Lab。你的询价编号是 ${id}。\n想做什么：${service[0]}\n节日主题：${data.holidayScenes === 'yes' ? '需要' : '未选择'}\n\n这是询价，不是付款。我们会通过邮件回复你，确认需求和时间。请留意收件箱和垃圾邮件文件夹。\n\n---\n\nHello${data.name ? ` ${data.name}` : ''},\n\nThank you for contacting Wonder Lab. Your inquiry reference is ${id}.\nRequest: ${service[1]}\nHoliday theme: ${data.holidayScenes === 'yes' ? 'requested' : 'not requested'}\n\n${terms} No payment is due now. Please check your inbox and spam folder.\n\nWonder Lab\nwonder07090518@gmail.com`
    : `Hello${data.name ? ` ${data.name}` : ''},\n\nThank you for contacting Wonder Lab. Your inquiry reference is ${id}.\nPlatform: ${data.platform}\nSelected package: ${data.package} — ${packages[data.package]}\nHoliday or seasonal scenes: ${data.holidayScenes === 'yes' ? 'requested' : 'not requested'}\n\n${terms}\n\nWe will review your brief and reply by email to confirm whether we can accept the project, the scope and timing. No payment is due now. Please check your inbox and spam folder.\n\nWonder Lab\nwonder07090518@gmail.com`;
  const send = async (to, subject, text, reply_to) => {
    const response = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `${id}-${to === data.email ? 'customer' : 'studio'}` }, body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], reply_to, subject, text }) });
    if (!response.ok) throw new Error('Email delivery failed');
  };
  try { await send('wonder07090518@gmail.com', `Wonder Lab 新询价 ${id}`, owner, data.email); }
  catch { return res.status(502).json({ error: 'We could not send your inquiry. Please email wonder07090518@gmail.com before trying again.' }); }
  try { await send(data.email, `${service ? 'Wonder Lab 已收到询价 / Inquiry received' : 'Wonder Lab inquiry received'} — ${id}`, customer, 'wonder07090518@gmail.com'); }
  catch { return res.status(200).json({ ok: true, id, confirmationSent: false, message: 'Your inquiry reached the studio, but your confirmation email could not be sent. Keep this reference. Do not pay now.' }); }
  return res.status(200).json({ ok: true, id, confirmationSent: true });
}
