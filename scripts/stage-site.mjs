#!/usr/bin/env node
/**
 * Stages clean public static files into _site/ for GitHub Pages deployment.
 * When deployed to a GitHub Pages project subpath without a custom CNAME,
 * rewrites root-relative URLs inside _site/ only so source HTML remains clean
 * for root domain production.
 */

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const OUT = join(ROOT, '_site');

const PUBLIC_ENTRIES = [
  '.nojekyll',
  '.well-known',
  '404.html',
  'index.html',
  'robots.txt',
  'llms.txt',
  'sitemap.xml',
  'assets',
  'data',
  'wallets',
  'technology',
  'exchanges',
  'mining',
  'ironwood',
  'ecosystem',
  'donate',
  'comparisons',
  'about',
  'contact',
  'privacy',
  'terms',
  'faq',
  'brand',
  'crowdfunding',
  'v-arrr',
  'community',
  'whitepaper',
  'roadmap',
];

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

for (const entry of PUBLIC_ENTRIES) {
  const src = join(ROOT, entry);
  if (existsSync(src)) {
    cpSync(src, join(OUT, entry), { recursive: true });
  }
}

const hasCname = existsSync(join(ROOT, 'CNAME'));
if (hasCname) {
  cpSync(join(ROOT, 'CNAME'), join(OUT, 'CNAME'));
}

const rawBase = hasCname ? '' : (process.env.PAGES_BASE_PATH || '').trim();
const basePath = rawBase && rawBase !== '/' ? `/${rawBase.replace(/^\/+|\/+$/g, '')}` : '';

function walkHtml(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkHtml(full, out);
    else if (extname(name) === '.html') out.push(full);
  }
  return out;
}

if (basePath) {
  const htmlFiles = walkHtml(OUT);
  for (const file of htmlFiles) {
    let html = readFileSync(file, 'utf8');
    // Rewrite root-relative href, src, data-releases-url, and meta refresh urls
    html = html.replace(/\b(href|src|data-releases-url)="\/(?!\/)/g, `$1="${basePath}/`);
    html = html.replace(/(content="0;\s*url=)\/(?!\/)/gi, `$1${basePath}/`);
    writeFileSync(file, html, 'utf8');
  }
  console.log(`Staged _site/ with subpath prefix "${basePath}" (${htmlFiles.length} HTML files updated).`);
} else {
  console.log('Staged _site/ for root domain deployment (no subpath rewriting).');
}
