// Usage: node scripts/check-unique-images.mjs
// Fails if any page-body <img src> on public pages is used more than once, or if two body images are byte-identical.
// Open Graph / Twitter meta images and favicons are not body images and are ignored.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { publicPages } from './public-pages.mjs';

const root = new URL('../', import.meta.url);
const uses = new Map();
for (const page of publicPages) {
  const html = await readFile(new URL(page, root), 'utf8');
  const body = html.slice(html.search(/<body[\s>]/));
  for (const [, src] of body.matchAll(/<(?:img|source)\b[^>]*?\ssrc(?:set)?="([^"\s]+)/g)) {
    const path = new URL(src, `https://www.wonderadlab.com/${page}`).pathname;
    if (!uses.has(path)) uses.set(path, []);
    uses.get(path).push(page);
  }
}

const problems = [];
const hashes = new Map();
for (const [path, pages] of uses) {
  if (pages.length > 1) problems.push(`${path} is used ${pages.length} times: ${pages.join(', ')}`);
  try {
    const hash = createHash('sha256').update(await readFile(new URL(path.slice(1), root))).digest('hex');
    if (hashes.has(hash)) problems.push(`${path} has the same sha256 as ${hashes.get(hash)}`);
    else hashes.set(hash, path);
  } catch { problems.push(`${path} is referenced but missing from the repo`); }
}

console.log(`Checked ${publicPages.length} public pages, ${uses.size} body images.`);
for (const [path, pages] of [...uses].sort()) console.log(`  ${path}  ←  ${pages.join(', ')}`);
if (problems.length) {
  console.error(`\nFAIL (${problems.length}):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('OK: every body image path is used once and every file is unique.');
