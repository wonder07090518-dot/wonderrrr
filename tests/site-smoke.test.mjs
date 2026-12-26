import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const apps = ['wordisland','suishuiji','civic-snapshot','framemap','hoursproof','roadkind'];
const guides = ['guides/index.html','guides/amazon-main-image-requirements.html','guides/etsy-listing-photo-size.html','guides/etsy-shop-banner-sizes.html','guides/shopify-product-image-sizes.html','guides/prepare-product-photos.html','guides/white-background-product-photos.html','guides/amazon-infographic-images.html','guides/etsy-thumbnail-crop.html','guides/lifestyle-product-photos.html','guides/amazon-main-image-set.html','guides/holiday-listing-photos.html','guides/christmas-pet-photo-tips.html','guides/christmas-dog-portrait-from-photo.html','guides/christmas-cat-portrait-from-photo.html','guides/memorial-christmas-pet-portrait.html','guides/christmas-card-photo-with-pet.html','guides/pet-and-owner-christmas-portrait.html','guides/new-year-listing-photos.html','guides/seasonal-listing-brief.html'];
const publicPages = () => [...marketing, 'privacy.html', ...guides];
const marketing = ['index.html','amazon-listing-images.html','etsy-listing-images.html','shopify-product-images.html','faq.html','christmas-pet-portrait.html'];
// Package values the inquiry route accepts (api/_inquiry-route.js): legacy packs plus the holiday request types.
const inquiryPackages = ['Trial','Standard','Complete','ChristmasPet','ChristmasSet','Portrait','Design','ProductImages','Documents','Other'];
const formOf = html => html.match(/<form id="inquiry-form" action="\/api\/inquiry" method="post"[^>]*>(.*?)<\/form>/s)[1];
test('Wonder Lab holiday homepage is bilingual, labels samples and has no prices or payment wording', async () => {
 const html = await read('index.html');
 assert.match(html, /<html lang="zh-CN"/);
 assert.match(html, /<title>[^<]*Wonder Lab<\/title>/);
 assert.match(html, /class="brand"[^>]*>Wonder Lab/);
 assert.doesNotMatch(html, /Wonder Ad Lab|Wonderland/);
 assert.match(html, /图片、设计、文档/);
 assert.match(html, /Images, design and documents — custom made for you/);
 assert.doesNotMatch(html, /US\$|PayPal|invoice|发票|Friends & Family|Goods &(?:amp;)? Services/i);
 for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`id="${id}"`), `missing anchor #${id}`);
 for (const id of ['services','holiday','inquire','faq']) assert.match(html.match(/<nav[^>]*>.*?<\/nav>/s)[0], new RegExp(`href="#${id}"`));
 const samples = [...html.matchAll(/<img\b[^>]*src="\/images\/holiday\/[^"]+"[^>]*>/g)].map(m => m[0]);
 assert.equal(samples.length, 6);
 for (const img of samples) assert.match(img, /alt="示例：[^"]*Sample:/);
 assert.match(html, /示例 \/ Sample/);
 assert.match(html, /不是客户作品/);
 assert.match(html, /src="\/wonder-wechat-qr\.png"/);
 assert.match(html, /微信扫码加好友/);
 assert.doesNotMatch(html, /script\.min\.js|site\.min\.css|<video/);
 assert.match(html, /wonder-lab\.css/);
});
test('homepage and holiday portrait inquiry forms keep the fields and values the route accepts', async () => {
 for (const file of ['index.html', 'christmas-pet-portrait.html']) {
  const html = await read(file);
  assert.match(html, /<script src="\/inquiry\.js" defer><\/script>/);
  const form = formOf(html);
  for (const field of ['email','name','platform','package','product','notes','photoLink','website','acknowledged','formStarted']) assert.ok(form.includes(`name="${field}"`), `${file}: ${field}`);
  assert.match(form, /<input type="hidden" name="platform" value="Other">/);
  const values = [...form.match(/<select name="package">(.*?)<\/select>/s)[1].matchAll(/value="([^"]+)"/g)].map(m => m[1]);
  assert.ok(values.length >= 3);
  for (const value of values) assert.ok(inquiryPackages.includes(value), `${file}: ${value}`);
  assert.match(form, /name="acknowledged" value="yes" required><span>我知道这是询价，不是付款。/);
  assert.match(form, /<noscript>/);
  assert.doesNotMatch(form, /PayPal|invoice|发票|US\$/i);
 }
 assert.match(formOf(await read('index.html')), /name="holidayScenes" value="yes"/);
});
test('WhatsApp buttons stay hidden until /contact-config.js has a real number', async () => {
 const config = await read('contact-config.js');
 assert.match(config, /^window\.WONDER_CONTACT = \{ whatsappNumber: "(\d{8,15})?" \};$/m, 'digits only with country code, or empty');
 const script = await read('contact.js');
 for (const file of ['index.html', 'christmas-pet-portrait.html']) {
  const html = await read(file);
  assert.match(html, /<script src="\/contact-config\.js" defer><\/script><script src="\/contact\.js" defer><\/script>/);
  const buttons = [...html.matchAll(/<a\b[^>]*data-whatsapp[^>]*>/g)].map(m => m[0]);
  assert.ok(buttons.length >= 1);
  for (const button of buttons) assert.match(button, /\shidden(?:\s|>)/);
 }
 const { runInNewContext } = await import('node:vm');
 const run = number => {
  const links = [{ hidden: true, href: '#inquire' }];
  const fallback = { classList: { removed: [], remove(name) { this.removed.push(name); } } };
  const document = { documentElement: { classList: { add() {} } }, querySelectorAll: selector => selector === '[data-whatsapp]' ? links : [fallback] };
  runInNewContext(script, { window: { WONDER_CONTACT: { whatsappNumber: number } }, document });
  return { link: links[0], fallback };
 };
 assert.equal(run('').link.hidden, true);
 assert.equal(run('').link.href, '#inquire');
 const synthetic = '1'.padEnd(11, '0'); // test input only, not a real number
 const on = run(synthetic);
 assert.equal(on.link.hidden, false);
 assert.equal(on.link.href, `https://wa.me/${synthetic}`);
 assert.deepEqual(on.fallback.classList.removed, ['primary']);
 assert.equal(run('12ab').link.hidden, true);
});
test('Etsy positioning explains the required photo and labels the illustration', async () => {
 const [home, etsy] = await Promise.all([read('index.html'), read('etsy-listing-images.html')]);
 const url = 'https://help.etsy.com/hc/en-us/articles/44297885802647-How-Do-Etsy-s-Listing-Image-Requirements-Apply-to-My-Listings';
 const hero = 'For Etsy: keep at least one unedited photo of the actual item against a real background in your listing; it does not have to be first. Wonder Lab does not take or edit that required photo. If you send several originals, we can help you mark which one to keep unedited. For additional images, we work from your real product photos. AI may assist background creation, layout exploration and lifestyle scenes, followed by human review, without changing the product’s appearance. We do not guarantee Etsy approval.';
 const pack = 'Etsy packages cover additional listing images only. Leave one unedited photo you took of the actual item against a real background in the listing. That required photo is not part of the pack, and we do not guarantee approval.';
 assert.ok(home.includes('href="/etsy-listing-images.html"'), 'the homepage still links the Etsy page');
 assert.ok(!home.includes(hero), 'the full Etsy note lives on the Etsy page, not the homepage hero');
 const note = etsy.match(/id="etsy-photo-note".*?<\/div>/s)[0];
 assert.ok(note.includes(hero));
 assert.ok(note.includes(`href="${url}">Please check Etsy’s current listing image requirements.</a>`));
 assert.ok(etsy.match(/FIXED VALIDATION PRICES.*?<\/section>/s)[0].includes(pack));
 assert.ok(etsy.includes(url));
 for (const file of publicPages()) {
  const html = await read(file);
  assert.doesNotMatch(html, /Etsy.compliant|guaranteed\s+(?:Etsy\s+)?approval|only change background and lighting/i);
 }
});
test('public pages have distinct metadata, structured data and sitemap entries', async () => {
 const sitemap = await read('sitemap.xml'); const titles = new Set();
 for (const file of publicPages()) {
  const html = await read(file);const path = file === 'index.html' ? '' : file === 'guides/index.html' ? 'guides/' : file === 'christmas-pet-portrait.html' ? 'christmas-pet-portrait' : file;
  assert.ok(html.includes(`<link rel="canonical" href="https://www.wonderadlab.com/${path}">`));
  assert.match(html, /name="robots" content="index,follow,max-image-preview:large"/);
  assert.match(html, /name="description" content="[^"]+"/);
  assert.match(html, /<html lang="zh-CN"/.test(html) ? /og:locale" content="zh_CN"/ : /og:locale" content="en_US"/);
  assert.match(html, /twitter:card" content="summary_large_image"/);
  assert.match(html, /wonder-lab-social\.jpg/);
  assert.doesNotMatch(html, /Wonder Ad Lab|wonder-ad-lab-social/);
  titles.add(html.match(/<title>(.*?)<\/title>/)[1]);
  for (const match of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)) {
   const graph = JSON.parse(match[1])['@graph'];
   for (const item of graph.filter(x=>['Organization','WebSite'].includes(x['@type']))) assert.equal(item.name,'Wonder Lab');
  }
  assert.ok(sitemap.includes(`<loc>https://www.wonderadlab.com/${path}</loc>`));
 }
 assert.equal(titles.size,publicPages().length);
 assert.doesNotMatch(sitemap, /payment|admin|stripe-test|services\/|api\//);
 const entries = [...sitemap.matchAll(/<url>(.*?)<\/url>/gs)].map(match => match[1]);
 assert.equal(entries.length, publicPages().length + apps.length * 2);
 const locations = entries.map(entry => entry.match(/<loc>(.*?)<\/loc>/)[1]);
 assert.equal(new Set(locations).size, entries.length);
 for (const entry of entries) {
  const dates = [...entry.matchAll(/<lastmod>(.*?)<\/lastmod>/g)];
  assert.equal(dates.length, 1);
  assert.ok(['2026-11-16','2026-11-17','2026-11-18','2026-11-23','2026-11-30','2026-12-01','2026-12-02','2026-12-25'].includes(dates[0][1]));
  const loc = entry.match(/<loc>(.*?)<\/loc>/)[1];
  const publicLocs = publicPages().map(file => `https://www.wonderadlab.com/${file === 'index.html' ? '' : file === 'guides/index.html' ? 'guides/' : file === 'christmas-pet-portrait.html' ? 'christmas-pet-portrait' : file}`);
  if (publicLocs.includes(loc)) assert.ok(['2026-11-30','2026-12-01','2026-12-02','2026-12-25'].includes(dates[0][1]));
 }
 assert.equal(JSON.parse(await read('site.webmanifest')).name,'Wonder Lab');
 assert.equal(JSON.parse(await read('site.webmanifest')).short_name,'Wonder Lab');
});
test('marketing and old payment page expose no checkout, payment wording or collection codes', async () => {
 for (const file of [...marketing, ...guides]) {
  const html = await read(file);
  // The WeChat add-friend QR (/wonder-wechat-qr.png) is allowed; payment QR codes (wechat.jpg, alipay.jpg) are not.
  assert.doesNotMatch(html, /Stripe|stripe|支付宝|微信收款|收款码|alipay|wechat\.jpg|¥\s*\d|payment\.html|membership/i);
  assert.doesNotMatch(html, /PayPal|invoice|发票|Friends &(?:amp;)? Family|Goods &(?:amp;)? Services/i, file);
  assert.match(html, /this website does not take payments\. 询价通过邮件回复，本网站不收款。<\/small><\/footer>/, file);
  if (file !== 'index.html') assert.doesNotMatch(html, /wonder-wechat-qr/, `${file}: the QR image appears once, on the homepage`);
 }
 const payment = await read('payment.html');
 assert.match(payment, /noindex/);
 assert.doesNotMatch(payment, /<script|<form|stripe|qr|checkout|payment\.js|PayPal|invoice/i);
 assert.match(payment, /href="\/#inquire"/);
 assert.match(await read('stripe-test.html'), /noindex/);
 const config = JSON.parse(await read('vercel.json'));
 for (const source of ['/stripe-test.html', '/stripe-test']) assert.deepEqual(config.redirects.find(x => x.source === source), { source, destination: '/', statusCode: 308 });
});
test('every old service redirects permanently and apps remain publicly available', async () => {
 const config = JSON.parse(await read('vercel.json'));
 for (const file of await readdir(new URL('../services',import.meta.url))) {
  if (!file.endsWith('.html')) continue;
  const redirect = config.redirects.find(x=>x.source === `/services/${file}`);
  assert.equal(redirect?.statusCode,308);
  assert.ok(['/', '/shopify-product-images.html','/amazon-listing-images.html','/etsy-listing-images.html'].includes(redirect.destination));
 }
 assert.ok(config.rewrites.some(x=>x.source==='/api/inquiry' && x.destination.includes('route=inquiry')));
 const sitemap = await read('sitemap.xml');
 for (const app of apps) for (const type of ['support','privacy']) {
  const file = `${app}-${type}.html`; await access(new URL(`../${file}`,import.meta.url));
  assert.ok(sitemap.includes(`/${file}</loc>`)); assert.doesNotMatch(await read(file), /Wonder Ad Lab/);
 }
});
test('admin can see and process revision history', async () => {
  const [html, script, css, delivery] = await Promise.all([read('admin.html'), read('admin.js'), read('admin-revisions.css'), read('api/notify-delivery.js')]);
  assert.match(html, /id="revisions"/);
  assert.match(html, /<option>修改申请<\/option><option>修改中<\/option>/);
  assert.match(html, /class="revision-list"/);
  assert.match(script, /counts\.revisions/);
  assert.match(script, /上传修改稿并邮件交付/);
  assert.match(script, /\['审核中', '制作中', '修改中'\]/);
  assert.match(delivery, /Wonder approval is required before delivery/);
  assert.match(delivery, /Test orders cannot be delivered/);
  assert.match(delivery, /Payment must be verified before delivery/);
  assert.match(delivery, /deliveryApprovedAt/);
  assert.match(delivery, /deliveryEmailSentAt/);
  assert.match(delivery, /Idempotency-Key/);
  assert.match(css, /\.revision-card/);
});

test('serverless API routes stay within the Vercel Hobby deployment limit', async () => {
  const { readdir } = await import('node:fs/promises');
  const apiFiles = (await readdir(new URL('../api', import.meta.url))).filter(name => name.endsWith('.js') && !name.startsWith('_'));
  assert.ok(apiFiles.length <= 12, `expected no more than 12 serverless functions, found ${apiFiles.length}`);
  assert.ok(apiFiles.includes('account-actions.js'));
});

test('guides share branding, complete social metadata, schema and accessible navigation', async () => {
 const faq = await read('faq.html');
 const header = faq.match(/<header.*?<\/header>/s)[0];
 const footer = (await read('guides/amazon-main-image-requirements.html')).match(/<footer.*?<\/footer>/s)[0];
 for (const file of publicPages().filter(file => file !== 'index.html')) assert.match(await read(file), /<nav[^>]*>.*?<a href="\/guides\/">[^<]*Guides<\/a>.*?<\/nav>/s);
 assert.match((await read('index.html')).match(/<footer.*?<\/footer>/s)[0], /<a href="\/guides\/">[^<]*Guides<\/a>/);
 for (const nav of [header, (await read('index.html')).match(/<nav.*?<\/nav>/s)[0]]) for (const [, href] of nav.matchAll(/href="\/?#([^"]+)"/g)) assert.match(await read('index.html'), new RegExp(`id="${href}"`), `nav anchor #${href} exists on the homepage`);
 assert.doesNotMatch(footer, /PayPal/);
 for (const file of guides) {
  const html = await read(file);
  assert.match(html, /<html lang="en"(?: data-theme="[a-z]+")?>/);
  assert.ok(html.includes(header));
  assert.ok(html.includes(footer), `${file} shares the guide footer`);
  assert.match(html, /class="skip" href="#main"/);
  assert.match(html, /<main id="main">/);
  assert.match(html, /href="\/wonder-lab.css"/);
  const title = html.match(/<title>(.*?)<\/title>/)[1];
  const description = html.match(/name="description" content="([^"]+)"/)[1];
  const canonical = html.match(/rel="canonical" href="([^"]+)"/)[1];
  for (const prefix of ['og','twitter']) {
   for (const [key,value] of [['title',title],['description',description],['image','https://www.wonderadlab.com/wonder-lab-social.jpg']]) assert.ok(html.includes(`${prefix}:${key}" content="${value}"`));
  }
  assert.ok(html.includes(`og:url" content="${canonical}"`));
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1])['@graph'];
  for (const type of ['Organization','WebSite','WebPage','BreadcrumbList']) assert.ok(graph.some(item => item['@type'] === type));
  assert.equal(graph.find(item => item['@type'] === 'WebPage').url,canonical);
  assert.match(html, /href="\/#inquire"/);
  assert.doesNotMatch(html, /<form|<iframe|checkout|payment\.js|js\.stripe|buy-button|paypal\.com\/sdk/i);
 }
});
test('guide facts distinguish platform requirements and include official references', async () => {
 const amazon = await read(guides[1]); const etsy = await read(guides[2]);
 const banners = await read(guides[3]); const shopify = await read(guides[4]);
 assert.match(amazon, /G1881/); assert.match(amazon, /at least 85%/);
 for (const size of ['500 px','1000 px','1600 px','10,000 px']) assert.ok(amazon.includes(size));
 assert.match(amazon, /category \/ marketplace style guides take precedence/);
 for (const size of ['2000 px','635 px','1 MB']) assert.ok(etsy.includes(size));
 assert.match(etsy, /115015663347/); assert.match(etsy, /44297885802647/);
 assert.match(etsy, /Most listings need at least one unedited/);
 for (const size of ['1200 × 160','1600 × 213','1200 × 300','1600 × 400','600 × 300','400 × 300','300 × 300','500 × 500','400 × 400','170 × 100','760 × 100']) assert.ok(banners.includes(size));
 assert.match(banners, /require Etsy Plus/);
 for (const phrase of ['5000 × 5000','25 megapixels','smaller than 20 MB','2048 × 2048','20-megapixel','does not require a white background']) assert.ok(shopify.includes(phrase));
 for (const html of [amazon,etsy,banners,shopify]) assert.match(html, /do not guarantee approval or sales/);
 for (const [file,guide] of [['amazon-listing-images.html',guides[1]],['etsy-listing-images.html',guides[2]],['shopify-product-images.html',guides[4]]]) assert.ok((await read(file)).includes(`href="/${guide}"`));
});
test('FAQ inquiry has generous spacing and navigation can wrap on phones', async () => {
 const css = await read('wonder-lab.css');
 assert.match(css, /\.text-hero \.faq\+p\{margin-top:56px;padding-top:8px\}/);
 assert.match(css, /nav\{flex-wrap:wrap/);
 assert.match(await read('faq.html'), /<\/details><\/div><p><a class="button primary" href="\/#inquire">[^<]*Send an inquiry/);
});

test('Amazon image set guide and llms.txt cover required facts and links', async () => {
 const html = await read('guides/amazon-main-image-set.html');
 for (const fact of ['G1881', 'at least 85%', 'RGB 255, 255, 255', '1000 px', 'contains-synthetic-performer', 'dc:subject', 'XMP', 'https://sellercentral.amazon.com/seller-forums/discussions/t/aa0aee06-aff4-497a-a4b6-9b2ebe06f715', 'GFXHCHYZRGJRBZA5', 'href="/amazon-listing-images.html"', 'does not guarantee approval or sales']) assert.ok(html.includes(fact), fact);
 assert.match(html, /1000 px is the minimum for zoom/);
 assert.match(html, /Across images[\s\S]*at least 85% product fill/);
 assert.ok((await read('amazon-listing-images.html')).includes('href="/guides/amazon-main-image-set.html"'));
 assert.ok((await read('guides/index.html')).includes('href="/guides/amazon-main-image-set.html"'));
 assert.match(html, /before upload|before adding them to listings/);
 const llms = await read('llms.txt');
 for (const value of ['Wonder Lab', 'https://www.wonderadlab.com/', 'US$19', 'US$59', 'US$129']) assert.ok(llms.includes(value));
 for (const guide of guides) assert.ok(llms.includes(`https://www.wonderadlab.com/${guide === 'guides/index.html' ? 'guides/' : guide}`));
 assert.doesNotMatch(llms, /Stripe|checkout|admin|payment\.html|PayPal/i);
 assert.match(llms, /this website does not take payments/);
});
test('holiday portrait page covers people and pets, is inquiry-only and shows no prices', async () => {
 const html = await read('christmas-pet-portrait.html');
 assert.match(html, /<html lang="zh-CN"/);
 assert.match(html, /<title>[^<]*Holiday Portraits of People &amp; Pets \| Wonder Lab<\/title>/);
 assert.match(html, /<h1>圣诞·新年节日画像/);
 assert.doesNotMatch(html.match(/<title>.*?<\/title>/)[0] + html.match(/<h1>.*?<\/h1>/)[0], /AI pet portrait/i);
 assert.match(html, /watermarked preview/i);
 assert.doesNotMatch(html, /US\$|PayPal|invoice|发票|checkout|Goods &(?:amp;)? Services|Friends &(?:amp;)? Family|22 December 2026|24 hours/i);
 assert.match(html, /not a printed card/);
 assert.match(html, /AI-generated example — not a client’s pet/);
 assert.match(html, /action="\/api\/inquiry"/);
 assert.match(html, /name="formStarted"/);
 for (const pattern of [/selects and retouches/i, /digital files/i, /no physical shipping/i, /does not take payments/, /人像/, /宠物/]) assert.match(html, pattern);
 assert.doesNotMatch(html, /js\.stripe|paypal\.com\/sdk|buy-button|guaranteed likeness/i);
 assert.match(html, /not an instant generator/);
 assert.match(html, /href="\/#inquire">微信扫码加好友/);
 const config = JSON.parse(await read('vercel.json'));
 assert.ok(config.rewrites.some(x => x.source === '/christmas-pet-portrait' && x.destination === '/christmas-pet-portrait.html'));
});

test('new holiday guides stay useful, honest and linked', async () => {
 const holiday = await read('guides/holiday-listing-photos.html');
 const pet = await read('guides/christmas-pet-photo-tips.html');
 const index = await read('guides/index.html');
 assert.match(holiday, /without changing the product|Do not change the product/i);
 assert.match(holiday, /https:\/\/sellercentral\.amazon\.com\/help\/hub\/reference\/external\/G1881/);
 assert.match(holiday, /44297885802647/);
 assert.match(holiday, /required unedited/);
 assert.doesNotMatch(holiday, /guaranteed approval|guaranteed sales|Wonder Ad Lab/i);
 assert.match(pet, /free, watermarked preview|free watermarked preview/i);
 assert.match(pet, /US\$9/); assert.match(pet, /US\$15/);
 assert.doesNotMatch(pet, /US\$9–12|US\$9-12|usually about 48 hours/i);
 assert.doesNotMatch(pet, /PayPal/);
 assert.match(pet, /does not take payments/);
 assert.match(pet, /not an instant generator/);
 assert.match(pet, /SAMPLE/);
 assert.match(pet, /href="\/christmas-pet-portrait/);
 assert.doesNotMatch(pet, /Wonder Ad Lab|guaranteed likeness/i);
 assert.ok(index.includes('href="/guides/holiday-listing-photos.html"'));
 assert.ok(index.includes('href="/guides/christmas-pet-photo-tips.html"'));
 assert.ok((await read('christmas-pet-portrait.html')).includes('href="/guides/christmas-pet-photo-tips.html"'));
});

test('new year and brief guides stay useful and linked', async () => {
 const ny = await read('guides/new-year-listing-photos.html');
 const brief = await read('guides/seasonal-listing-brief.html');
 const index = await read('guides/index.html');
 assert.match(ny, /without changing the product|Do not alter how the product looks/i);
 assert.match(ny, /G1881/);
 assert.match(ny, /44297885802647/);
 assert.match(ny, /required unedited/);
 assert.doesNotMatch(ny, /guaranteed approval|Wonder Ad Lab|checkout/i);
 assert.match(brief, /Send an inquiry/);
 assert.match(brief, /G1881/);
 assert.doesNotMatch(brief, /PayPal|invoice/i);
 assert.match(brief, /this website does not take payments/);
 assert.doesNotMatch(brief, /Wonder Ad Lab|checkout|guaranteed approval/i);
 assert.ok(index.includes('href="/guides/new-year-listing-photos.html"'));
 assert.ok(index.includes('href="/guides/seasonal-listing-brief.html"'));
});

test('Christmas pet guides use distinct labelled samples and explain the offer', async () => {
 const samples = {
  'guides/christmas-dog-portrait-from-photo.html': '/guide-christmas-dog-sample.webp',
  'guides/christmas-cat-portrait-from-photo.html': '/guide-christmas-cat-sample.webp',
  'guides/memorial-christmas-pet-portrait.html': '/guide-memorial-pet-sample.webp',
  'guides/christmas-card-photo-with-pet.html': '/guide-christmas-card-sample.webp',
  'guides/pet-and-owner-christmas-portrait.html': '/guide-pet-owner-sample.webp',
 };
 const titles = new Set();
 for (const [file, image] of Object.entries(samples)) {
  const html = await read(file);
  const title = html.match(/<title>(.*?)<\/title>/)[1];
  assert.ok(!titles.has(title), `duplicate title: ${title}`);
  titles.add(title);
  assert.match(html, /SAMPLE\s*\/\s*AI-generated example/i);
  assert.ok(html.includes(`src="${image}" width="864" height="1152"`));
  for (const [otherFile, otherImage] of Object.entries(samples)) {
   if (otherFile !== file) assert.ok(!html.includes(otherImage), `${otherImage} used on ${file}`);
  }
  assert.ok(html.includes('href="/christmas-pet-portrait"'));
  assert.ok(html.includes('href="/guides/christmas-pet-photo-tips.html"'));
  assert.match(html, /US\$9/); assert.match(html, /US\$15/);
  assert.doesNotMatch(html, /US\$9–12|US\$9-12|usually about 48 hours/i);
  for (const pattern of [/US\$5/, /24 hours/, /22 December 2026/, /23 December 2026/, /America\/Toronto/, /selects and retouches/i, /free watermarked preview/i, /no physical shipping/i]) assert.match(html, pattern);
  assert.match(html, /the studio confirms the next steps with you directly; this website does not take payments\./);
  assert.match(html, /not an instant generator|digital (?:JPG|file)/i);
  assert.doesNotMatch(html, /checkout|Wonder Ad Lab|PayPal|Goods & Services|Friends & Family/i);
 }
});
