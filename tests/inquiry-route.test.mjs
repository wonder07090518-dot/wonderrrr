import assert from 'node:assert/strict';
import test from 'node:test';
import handler, { isJunkProduct } from '../api/_inquiry-route.js';
let counter = 0;
const started = () => String(Date.now() - 10000);
const valid = { email: 'seller@example.com', name: 'Seller', platform: 'Amazon', package: 'Standard', product: 'Ceramic vase', notes: 'Warm setting', photoLink: 'https://example.com/photos', website: '', acknowledged: 'yes', formStarted: started() };
async function call(body, opts={}) {
 const res = { headers:{}, setHeader(k,v){this.headers[k]=v;}, status(code){this.code=code;return this;},json(data){this.data=data;return this;} };
 const payload = body && typeof body === 'object' && !Array.isArray(body) && body.formStarted === undefined && body !== valid ? { formStarted: started(), ...body } : body;
 await handler({method:'POST',headers:{'x-forwarded-for':`test-${++counter}`},body: payload,...opts},res); return res;
}
test('inquiry validates all inputs before sending and rejects bots', async () => {
 for (const patch of [{email:'bad'}, {platform:'Invalid'}, {package:'toString'}, {product:''}, {notes:'a'.repeat(3001)}, {photoLink:'javascript:alert(1)'}, {name:'a\r\nb'}, {acknowledged:''}, {website:'bot'}, {email:[]}]) assert.equal((await call({...valid,...patch})).code,400);
 assert.equal((await call('{')).code,400);
 assert.equal((await call(valid,{method:'GET'})).code,405);
});
test('inquiry rejects junk product names without blocking real product names that include test', () => {
 for (const value of ['Test', 'test', 'TESTING', 'test 123', 'test123', 'asdf', 'n/a', '....', 'aaaa']) assert.equal(isJunkProduct(value), true);
 for (const value of ['Ceramic vase', 'Pregnancy test kit', 'COVID test strips', 'Test tube vase', 'Water testing kit']) assert.equal(isJunkProduct(value), false);
});
test('inquiry rejects too-fast or missing form timers and Test-style product spam before mail is configured', async () => {
 const key=process.env.RESEND_API_KEY,from=process.env.MAIL_FROM;
 try {
  process.env.RESEND_API_KEY='mock-key';process.env.MAIL_FROM='Wonder Lab <studio@example.com>';
  const original=globalThis.fetch; let calls=0; globalThis.fetch=async()=>{calls+=1;return {ok:true};};
  try {
   assert.equal((await call({...valid, formStarted: ''})).code,400);
   assert.equal((await call({...valid, formStarted: String(Date.now())})).code,400);
   assert.equal((await call({...valid, formStarted: 'soon'})).code,400);
   assert.equal((await call({...valid, product: 'Test', notes: ''})).code,400);
   assert.equal((await call({...valid, product: 'testing', notes: ''})).code,400);
   // Historical self-tests: WL-20261117-5D3B and WL-20261201-3CA6, 5484, 10B9.
   for (const field of ['product', 'name', 'notes']) for (const marker of ['SELFTEST-123', 'not a customer', 'not a real order', 'inquiry-test']) assert.equal((await call({...valid, [field]: `Example ${marker}`})).code, 400);
   for (const email of ['77b27fc4bdf94ff2ae1e9ca8934dd648@mail.grokbot.com', 'wonder07090518+inquiry-test-20261117@gmail.com']) assert.equal((await call({...valid, email})).code, 400);
   assert.equal((await call({...valid, formStarted: String(Date.now() - 8 * 86400000)})).code, 400);
   assert.equal(calls, 0);
   for (const product of ['Pregnancy test kit', 'COVID test strips', 'Test tube vase', 'Water testing kit']) assert.equal((await call({...valid, product})).code, 200);
   assert.equal((await call({...valid, notes: 'Please ignore the messy background behind the mug'})).code, 200);
  } finally { globalThis.fetch=original; }
 } finally { if(key===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=key;if(from===undefined)delete process.env.MAIL_FROM;else process.env.MAIL_FROM=from; }
});
test('inquiry fails closed without mail configuration', async () => {
 const key=process.env.RESEND_API_KEY,from=process.env.MAIL_FROM;
 try { delete process.env.RESEND_API_KEY;delete process.env.MAIL_FROM;assert.equal((await call(valid)).code,503); }
 finally { if(key!==undefined)process.env.RESEND_API_KEY=key;if(from!==undefined)process.env.MAIL_FROM=from; }
});
test('inquiry sends Chinese studio notice and English confirmation with payment boundaries', async () => {
 const original=globalThis.fetch,key=process.env.RESEND_API_KEY,from=process.env.MAIL_FROM;const sent=[];
 process.env.RESEND_API_KEY='mock-key';process.env.MAIL_FROM='Wonder Lab <studio@example.com>';
 globalThis.fetch=async (url,options)=>{assert.equal(url,'https://api.resend.com/emails');sent.push(JSON.parse(options.body));return {ok:true};};
 try {
  const opts={headers:{'x-forwarded-for':'successful-seller'}};
  const res=await call({...valid, holidayScenes: 'yes'},opts);assert.equal(res.code,200);assert.match(res.data.id,/^WL-\d{8}-[A-F0-9]{4}$/);assert.equal(sent.length,2);
  assert.deepEqual(sent[0].to,['wonder07090518@gmail.com']);assert.equal(sent[0].reply_to,valid.email);
  for(const value of Object.entries(valid).filter(([key,value])=>value && !['acknowledged','website','formStarted'].includes(key)).map(([,value])=>value)) assert.ok(sent[0].text.includes(value));
  assert.match(sent[0].text,/节日场景：是/);assert.match(sent[0].text,/这是询价，不是付款/);assert.match(sent[0].text,/确认到账后才开工/);
  assert.deepEqual(sent[1].to,[valid.email]);assert.match(sent[1].text,/Standard — US\$59/);assert.match(sent[1].text,/Holiday or seasonal scenes: requested/);
  for(const mail of sent){assert.match(mail.text,/PayPal invoice/);assert.match(mail.text,/Goods & Services/);assert.ok(mail.text.includes(res.data.id));assert.doesNotMatch(mail.text,/Stripe|支付宝|微信|会员/);}
  assert.match(sent[1].text,/Work starts only after payment is confirmed/);assert.match(sent[1].text,/Friends & Family/);assert.doesNotMatch(sent[1].text,/[\u3400-\u9fff]/);
  assert.equal((await call(valid,opts)).code,429);assert.equal(sent.length,2);
  globalThis.fetch=async()=>({ok:false});assert.equal((await call(valid)).code,502);
  assert.equal((await call(valid,{headers:{'x-forwarded-for':'successful-seller'}})).code,429);
  let calls=0;globalThis.fetch=async()=>({ok:++calls===1});const partial=await call(valid);assert.equal(partial.code,200);assert.equal(partial.data.confirmationSent,false);
  sent.length=0;globalThis.fetch=async (url,options)=>{sent.push(JSON.parse(options.body));return {ok:true};};
  const pet=await call({...valid, platform:'Other', package:'ChristmasPet', product:'Maple, golden retriever', holidayScenes:''});
  assert.equal(pet.code,200);assert.match(sent[0].text,/ChristmasPet US\$9/);assert.doesNotMatch(sent[0].text,/US\$9–12|US\$9-12/);assert.match(sent[0].text,/这是询价，不是付款/);assert.match(sent[1].text,/ChristmasPet — US\$9/); assert.match(sent[1].text,/PayPal payment link/); assert.match(sent[1].text,/No payment is due now/); assert.match(sent[1].text,/unmarked files starts only after payment is confirmed/);
  assert.match(sent[1].text,/24 hours/);
  assert.match(sent[1].text,/America\/Toronto/);
  assert.doesNotMatch(sent[1].text,/US\$9–12|US\$9-12|usually about 48 hours/);
  sent.length=0;
  const set=await call({...valid, platform:'Other', package:'ChristmasSet', product:'Maple, golden retriever', holidayScenes:''});
  assert.equal(set.code,200); assert.match(sent[0].text,/ChristmasSet US\$15/); assert.match(sent[0].text,/这是询价，不是付款/); assert.match(sent[1].text,/ChristmasSet — US\$15/); assert.match(sent[1].text,/24 hours/); assert.match(sent[1].text,/PayPal payment link/); assert.match(sent[1].text,/America\/Toronto/);
 } finally {globalThis.fetch=original;if(key===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=key;if(from===undefined)delete process.env.MAIL_FROM;else process.env.MAIL_FROM=from;}
});
