#!/usr/bin/env node
/**
 * Stages clean public static files into _site/ for GitHub Pages deployment.
 * Adds content-hash cache busting (?v=<hash>) to local CSS/JS references inside
 * _site/ so browser caches never serve stale stylesheets after a deploy.
 * When deployed to a GitHub Pages project subpath without a custom CNAME,
 * rewrites root-relative URLs inside _site/ only so source HTML remains clean
 * for root domain production.
 */

import { createHash } from 'node:crypto';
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
  'sitemap-blog.xml',
  'assets',
  'blog',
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
  'team',
  'discord',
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
const rawBaseUrl = hasCname ? '' : (process.env.PAGES_BASE_URL || '').trim().replace(/\/+$/, '');
const stageBaseUrl = rawBaseUrl && !/^https:\/\/piratechain\.com$/i.test(rawBaseUrl) ? rawBaseUrl : '';

function walkFiles(dir, exts, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkFiles(full, exts, out);
    else if (exts.includes(extname(name))) out.push(full);
  }
  return out;
}

// Compute 8-char content hashes for local CSS and JS assets
const assetHashes = new Map();
for (const sub of ['assets/css', 'assets/js']) {
  const dir = join(OUT, sub);
  if (!existsSync(dir)) continue;
  for (const file of walkFiles(dir, ['.css', '.js'])) {
    const rel = `/${file.slice(OUT.length + 1).replace(/\\/g, '/')}`;
    const hash = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8);
    assetHashes.set(rel, hash);
  }
}

const htmlFiles = walkFiles(OUT, ['.html']);
for (const file of htmlFiles) {
  let html = readFileSync(file, 'utf8');

  // Append ?v=<hash> cache-buster to local CSS/JS references
  for (const [assetPath, hash] of assetHashes.entries()) {
    html = html.replaceAll(`"${assetPath}"`, `"${assetPath}?v=${hash}"`);
  }

  // Rewrite root-relative URLs when deploying to a GitHub Pages subpath
  if (basePath) {
    html = html.replace(/\b(href|src|data-releases-url|data-search-index)="\/(?!\/)/g, `$1="${basePath}/`);
    html = html.replace(/(content="0;\s*url=)\/(?!\/)/gi, `$1${basePath}/`);
  }

  // Rewrite OG/Twitter absolute URLs in _site/ only for non-production preview hosts (e.g. github.io)
  if (stageBaseUrl) {
    html = html.replace(
      /(<meta\s+(?:property="og:(?:image|url)"|name="twitter:image")\s+content=")https:\/\/piratechain\.com\//gi,
      `$1${stageBaseUrl}/`
    );
  }

  writeFileSync(file, html, 'utf8');
}

// Rewrite local paths inside blog/search-index.json for GitHub Pages subpath previews
if (basePath) {
  const idxFile = join(OUT, 'blog', 'search-index.json');
  if (existsSync(idxFile)) {
    const entries = JSON.parse(readFileSync(idxFile, 'utf8')).map((item) => ({
      ...item,
      url: item.url.startsWith('/') ? `${basePath}${item.url}` : item.url,
      cover: item.cover && item.cover.startsWith('/') ? `${basePath}${item.cover}` : item.cover,
    }));
    writeFileSync(idxFile, JSON.stringify(entries), 'utf8');
  }
}

console.log(
  basePath
    ? `Staged _site/ with subpath "${basePath}" and ${assetHashes.size} cache-busted assets (${htmlFiles.length} HTML files).`
    : `Staged _site/ for root domain with ${assetHashes.size} cache-busted assets (${htmlFiles.length} HTML files).`
);
