#!/usr/bin/env node
// Free IndexNow submission (Bing and other participating engines). No account required.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const key = 'bb202e47353e40e5a92793f074f98f2a';
const sitemap = await readFile(new URL('../sitemap.xml', import.meta.url), 'utf8');
const urls = [...sitemap.matchAll(/<loc>(https:\/\/www\.wonderadlab\.com[^<]*)<\/loc>/g)].map(m => m[1]);
if (!urls.length) {
  console.error('No sitemap URLs found.');
  process.exit(1);
}
const body = {
  host: 'www.wonderadlab.com',
  key,
  keyLocation: `https://www.wonderadlab.com/${key}.txt`,
  urlList: urls
};
const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(body)
});
const text = await res.text();
console.log(`IndexNow ${res.status} ${res.statusText} (${urls.length} URLs)`);
if (text) console.log(text);
if (!res.ok && res.status !== 202) process.exit(1);
