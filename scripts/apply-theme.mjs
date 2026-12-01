// Usage: edit "theme" in /theme.json, then run `node scripts/apply-theme.mjs` and deploy.
// Writes data-theme="<id>" onto <html> of every public page (no flash, no JS needed) and syncs <meta name="theme-color">.
// Homepage hero images tagged data-theme-hero="<id>" are shown by CSS; this also makes the visible one load eagerly
// (fetchpriority="high") and the hidden ones loading="lazy", so the hidden hero is never downloaded.
// Season dates live in /workspace/wonderlab/holiday-calendar.md (outside this repo).
import { readFile, writeFile } from 'node:fs/promises';
import { publicPages } from './public-pages.mjs';

const root = new URL('../', import.meta.url);
const allowed = ['default', 'christmas', 'newyear', 'cny', 'valentine', 'easter', 'mothersday', 'independenceday', 'halloween', 'blackfriday'];
const paper = { default: '#f3f0e9', christmas: '#f2ece1', newyear: '#f2f1ee', cny: '#f5efe6', valentine: '#f5efec', easter: '#f3f2ea', mothersday: '#f5f0ec', independenceday: '#f2f1ec', halloween: '#f1ece4', blackfriday: '#efeeeb' };

const heroes = ['default', 'christmas']; // themes with their own homepage hero; others fall back to default

const { theme } = JSON.parse(await readFile(new URL('theme.json', root), 'utf8'));
if (!allowed.includes(theme)) {
  console.error(`theme.json: unknown theme "${theme}". Allowed: ${allowed.join(', ')}`);
  process.exit(1);
}

let changed = 0;
for (const page of publicPages) {
  const file = new URL(page, root);
  const html = await readFile(file, 'utf8');
  if (!/<html\b[^>]*>/.test(html)) throw new Error(`${page}: no <html> tag`);
  const next = html
    .replace(/<html\b([^>]*)>/, (_, attrs) => `<html${attrs.replace(/\s+data-theme="[^"]*"/, '')} data-theme="${theme}">`)
    .replace(/<meta name="theme-color" content="[^"]*">/, `<meta name="theme-color" content="${paper[theme]}">`)
    .replace(/<img\b[^>]*\sdata-theme-hero="([a-z]+)"[^>]*>/g, (tag, id) => {
      const plain = tag.replace(/\s+(?:loading|fetchpriority)="[^"]*"/g, '');
      const active = id === (heroes.includes(theme) ? theme : 'default');
      return plain.replace(/>$/, active ? ' fetchpriority="high">' : ' loading="lazy">');
    });
  if (next !== html) { await writeFile(file, next); changed++; }
}
console.log(`Theme "${theme}" applied to ${publicPages.length} public pages (${changed} updated).`);
