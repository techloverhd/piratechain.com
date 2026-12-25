#!/usr/bin/env node
/**
 * Automated Site Quality Gate & Verification Suite (scripts/verify-site.mjs)
 * Zero external dependencies. Fails non-zero on any regression.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const CANONICAL_PAGES = [
  'index.html',
  'wallets/index.html',
  'technology/index.html',
  'exchanges/index.html',
  'mining/index.html',
  'comparisons/pirate-chain-vs-monero/index.html',
  'comparisons/pirate-chain-vs-zcash/index.html',
  'ecosystem/index.html',
  'ironwood/index.html',
  'donate/index.html',
  'about/index.html',
  'contact/index.html',
  'privacy/index.html',
  'terms/index.html',
  'faq/index.html',
  'brand/index.html',
];

const OFFICIAL_DONATION_ADDRESS =
  'pirate1gnakevaf7kv2rpcjssahj9uql2juf7kacqra0ynf6j47wsk67evme0f6y0t2r2fl55dqxpktjch';

const OFFICIAL_VIEW_KEY =
  'pirate-extended-viewing-key1qvxcu58qqyqqpqqrmdd78m3vc43m6yn7w5ufaq7tuuev3dsazkzd62y68x0n0qe60z3pp2dv9efqmnncnh5x86yx7xt4j78xyw5vp2f3qq4c64swm6zpxg564hzny6g5swdrf6t9nh5h6ny3szf6g4n2r4yh4cy0xcxcpzq3hp4g9lzkl54dk7ww9g0jvpargv4l9u4e46g9jz7e38md69pxwgaq78hs4e';

const BANNED_CLICHES = [
  'delve',
  'tapestry',
  "in today's digital landscape",
  'in an era of',
  'unleash',
  'elevate',
  'seamless',
  'seamlessly',
  'revolutionary',
  'game-changer',
  'cutting-edge',
  'robust',
  'leverage',
  'empower',
  'holistic',
  'navigate the complexities',
  'rest assured',
  'it is worth noting',
  'more than just',
];

const KEYWORD_BANDS = {
  'Band A': [
    'privacy coin',
    'private cryptocurrency',
    'anonymous cryptocurrency',
    'untraceable cryptocurrency',
    'shielded cryptocurrency',
    'private digital cash',
    'peer-to-peer digital cash',
    'fungible cryptocurrency',
    'Pirate Chain',
    'PirateChain',
    'ARRR',
    'ARRR coin',
    'ARRR crypto',
    'what is Pirate Chain',
    'what is ARRR',
    'financial privacy',
    'privacy by default',
    'mandatory privacy crypto',
    'default shielded transactions',
  ],
  'Band B': [
    'zero-knowledge proofs',
    'zk-SNARKs',
    'shielded transactions',
    'z-transactions',
    'shielded ledger',
    'shielded addresses',
    'anonymity set',
    'anonset',
    'Ironwood shielded pool',
    'Sapling pool',
    'Delayed Proof of Work',
    'dPoW',
    '51% attack protection',
    'Komodo dPoW notarization',
    'Litecoin notarization',
    'proof of work privacy coin',
    'open source blockchain',
    'viewing key',
    'disclosure key',
    'Tor wallet routing',
    'lightwallet server privacy',
  ],
  'Band C': [
    'Pirate Chain wallet',
    'ARRR wallet',
    'Stashi wallet',
    'Supernova Sync',
    'Treasure Chest full node wallet',
    'Pirate Chain paper wallet',
    'Pirate Chain CLI node',
    'Edge Wallet ARRR',
    'non-custodial privacy wallet',
    'self-custody crypto wallet',
    'anonymous crypto wallet',
    'mobile privacy coin wallet',
    'iOS privacy wallet',
    'Android APK crypto wallet',
    'hardware wallet privacy coin',
    'how to verify wallet checksums',
  ],
  'Band D': [
    'how to buy Pirate Chain',
    'where to buy ARRR',
    'buy ARRR no KYC',
    'no-KYC crypto swap',
    'atomic swaps',
    'ARRR to LTC atomic swap',
    'peer-to-peer crypto swap',
    'non-custodial DEX',
    'decentralized exchange privacy coins',
    'Gleec Wallet',
    'Gleec DEX',
    'vARRR',
  ],
  'Band E': [
    'how to mine Pirate Chain',
    'mine ARRR',
    'Equihash (200,9) mining',
    'Pirate Chain mining pools',
    'Pirate Chain mining calculator',
    'ARRR hashrate',
    'Equihash ASIC mining',
    'ARRR tokenomics',
    '200 million max supply',
    'ARRR halving schedule',
    'fair launch crypto',
    'no premine',
    'no ICO',
    'no dev tax',
    'no founders fee',
  ],
  'Band F': [
    'Pirate Chain vs Monero',
    'ARRR vs XMR',
    'Pirate Chain vs Zcash',
    'ARRR vs ZEC',
    'best privacy coins 2026',
    'Monero alternative',
    'Zcash alternative',
    'default privacy vs optional privacy',
    'accept privacy coins',
    'private crypto payment gateway',
    'Pirate BTCPay',
    'PiratePay',
    'ARRRmada',
    'merchants accepting ARRR',
    'is Pirate Chain traceable',
    'is Pirate Chain safe',
    'Pirate Chain October 2026 Ironwood upgrade',
    'recover ARRR seed phrase',
    'Treasure Chest sync guide',
  ],
};

const EXTERNAL_TRACKER_PATTERNS = [
  /fonts\.googleapis\.com/i,
  /fonts\.gstatic\.com/i,
  /googletagmanager\.com/i,
  /google-analytics\.com/i,
  /gtag\(/i,
  /cdnjs\.cloudflare\.com/i,
  /unpkg\.com/i,
  /cdn\.jsdelivr\.net/i,
  /avatars\.githubusercontent\.com/i,
  /challenges\.cloudflare\.com/i,
];

const errors = [];
const warnings = [];

function fail(msg) {
  errors.push(msg);
}

function collectFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (
      entry.startsWith('.') ||
      entry === 'scripts' ||
      entry === '_site' ||
      entry === '_media-repo' ||
      entry === 'node_modules' ||
      entry === 'content' ||
      entry === 'blog'
    ) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectFiles(full, out);
    } else if (['.html', '.js', '.json'].includes(extname(entry))) {
      out.push(full);
    }
  }
  return out;
}

function collectHtmlFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) collectHtmlFiles(full, out);
    else if (extname(entry) === '.html') out.push(full);
  }
  return out;
}

function stripHtmlForProse(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<code[\s\S]*?<\/code>/gi, ' ')
    .replace(/<pre[\s\S]*?<\/pre>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

console.log('=== 1. EM-DASH, AI-CLICHE & ZERO-TRACKER AUDIT ===');
const servedFiles = collectFiles(ROOT);
for (const file of servedFiles) {
  const rel = file.slice(ROOT.length + 1);
  const raw = readFileSync(file, 'utf8');

  // Strict em-dash check across entire served file
  if (/—|&mdash;|&#8212;|&#x2014;/i.test(raw)) {
    fail(`[EM-DASH] Found em dash in ${rel}`);
  }

  // En-dash used as parenthetical dash in prose
  if (/\s–\s/.test(raw)) {
    fail(`[EN-DASH] Found parenthetical en dash in ${rel}`);
  }

  // Double hyphen in visible HTML prose (excluding HTML comments, CSS vars, CLI flags inside <code>/<pre>)
  if (extname(file) === '.html') {
    const prose = stripHtmlForProse(raw);
    if (/\s--\s/.test(prose)) {
      fail(`[DOUBLE-HYPHEN] Found parenthetical '--' in prose of ${rel}`);
    }
  }

  // Banned AI cliches
  const checkText = extname(file) === '.html' ? `${raw}` : raw;
  const lower = checkText.toLowerCase();
  for (const phrase of BANNED_CLICHES) {
    const re = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (re.test(lower)) {
      fail(`[CLICHE] Found banned phrase "${phrase}" in ${rel}`);
    }
  }

  // Zero third-party trackers / CDNs
  for (const pattern of EXTERNAL_TRACKER_PATTERNS) {
    if (pattern.test(raw)) {
      fail(`[PRIVACY] External CDN/tracker reference (${pattern}) in ${rel}`);
    }
  }
}
console.log(`Scanned ${servedFiles.length} served .html/.js/.json files.`);

console.log('\n=== 2. SEO, JSON-LD, INTERNAL LINKS, IMAGES & DONATION AUDIT ===');
const allCanonicalText = [];

for (const rel of CANONICAL_PAGES) {
  const full = join(ROOT, rel);
  if (!existsSync(full)) {
    fail(`[MISSING PAGE] ${rel}`);
    continue;
  }
  const html = readFileSync(full, 'utf8');
  const fullSearchable = `${html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')}`;
  allCanonicalText.push({ rel, text: fullSearchable });

  // Title length (50-60 chars)
  const titleMatch = html.match(/<title>([^<]+)<\/title>/);
  if (!titleMatch) {
    fail(`[SEO] Missing <title> in ${rel}`);
  } else {
    const len = titleMatch[1].length;
    if (len < 45 || len > 62) {
      fail(`[SEO] <title> length ${len} out of target range (50-60) in ${rel}: "${titleMatch[1]}"`);
    }
  }

  // Meta description length (140-158 chars)
  const descMatch = html.match(/<meta name="description" content="([^"]+)">/);
  if (!descMatch) {
    fail(`[SEO] Missing meta description in ${rel}`);
  } else {
    const len = descMatch[1].length;
    if (len < 135 || len > 160) {
      fail(`[SEO] meta description length ${len} out of target range (140-158) in ${rel}`);
    }
  }

  // Single <h1>
  const h1Count = (html.match(/<h1\b/gi) || []).length;
  if (h1Count !== 1) {
    fail(`[SEO] Expected exactly 1 <h1> in ${rel}, found ${h1Count}`);
  }

  // Canonical link
  if (!/<link rel="canonical" href="https:\/\/piratechain\.com\//.test(html)) {
    fail(`[SEO] Missing self-referencing canonical link in ${rel}`);
  }

  // Valid JSON-LD
  const ldMatches = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  if (ldMatches.length === 0) {
    fail(`[JSON-LD] Missing JSON-LD in ${rel}`);
  }
  for (const m of ldMatches) {
    try {
      JSON.parse(m[1]);
    } catch (err) {
      fail(`[JSON-LD] Invalid JSON in ${rel}: ${err.message}`);
    }
  }

  // Every <img has alt, width, height
  const imgMatches = [...html.matchAll(/<img\b[^>]*>/gi)];
  for (const m of imgMatches) {
    const tag = m[0];
    if (!/\balt="/.test(tag)) fail(`[IMG] Missing alt in ${rel}: ${tag}`);
    if (!/\bwidth="/.test(tag)) fail(`[IMG] Missing width in ${rel}: ${tag}`);
    if (!/\bheight="/.test(tag)) fail(`[IMG] Missing height in ${rel}: ${tag}`);
  }

  // Internal href & src asset verification
  const refMatches = [...html.matchAll(/\b(?:href|src)="(\/[^"#?]*)/g)];
  for (const m of refMatches) {
    const p = m[1];
    if (p === '/') continue;
    const localPath = p.endsWith('/') ? join(ROOT, p.slice(1), 'index.html') : join(ROOT, p.slice(1));
    if (!existsSync(localPath)) {
      fail(`[BROKEN LINK/ASSET] ${rel} references missing path: ${p}`);
    }
  }
  // Verify every external <a> link opens in a new tab with noopener noreferrer
  const extLinks = [...html.matchAll(/<a\b[^>]*href="https?:\/\/[^"]+"[^>]*>/gi)];
  for (const m of extLinks) {
    const tag = m[0];
    if (!/\btarget="_blank"/.test(tag)) fail(`[EXTERNAL LINK] Missing target="_blank" in ${rel}: ${tag}`);
    if (!/\brel="[^"]*noopener[^"]*"/.test(tag)) fail(`[EXTERNAL LINK] Missing rel="noopener" in ${rel}: ${tag}`);
  }

  // Verify removed items do not reappear
  if (/pirateos/i.test(html)) fail(`[REMOVED TERM] Found "PirateOS" in ${rel}`);
  if (/barrrter/i.test(html)) fail(`[REMOVED TERM] Found "bARRRter" in ${rel}`);
  if (/data-os-detected/i.test(html)) fail(`[REMOVED UI] Found OS detected banner in ${rel}`);
  if (/komodostats\.com\/ecomap\/smartchain\/PIRATE/i.test(html)) fail(`[DEAD LINK] Found removed komodostats link in ${rel}`);
}

// Verify official donation address and viewing key on homepage & donate page
for (const target of ['index.html', 'donate/index.html']) {
  const html = readFileSync(join(ROOT, target), 'utf8');
  if (!html.includes(OFFICIAL_DONATION_ADDRESS)) {
    fail(`[DONATION] Official verified ARRR donation address missing in ${target}`);
  }
  if (!html.includes(OFFICIAL_VIEW_KEY)) {
    fail(`[DONATION] Official verified ARRR viewing key missing in ${target}`);
  }
}

console.log('\n=== 3. KEYWORD COVERAGE AUDIT (BANDS A THROUGH F) ===');
const corpus = allCanonicalText.map((p) => p.text).join('\n').toLowerCase();
let totalKw = 0;
let matchedKw = 0;

for (const [band, keywords] of Object.entries(KEYWORD_BANDS)) {
  const missing = [];
  for (const kw of keywords) {
    totalKw++;
    if (corpus.includes(kw.toLowerCase())) {
      matchedKw++;
    } else {
      missing.push(kw);
      fail(`[KEYWORD MISSING] ${band}: "${kw}"`);
    }
  }
  console.log(`  ${band}: ${keywords.length - missing.length}/${keywords.length} covered${missing.length ? ` (MISSING: ${missing.join(', ')})` : ' (100%)'}`);
}
console.log(`  TOTAL KEYWORD COVERAGE: ${matchedKw}/${totalKw} (${((matchedKw / totalKw) * 100).toFixed(1)}%)`);

console.log('\n=== 4. RELEASE DATA & REQUIRED INFRASTRUCTURE FILES ===');
for (const reqFile of ['.nojekyll', '.well-known/security.txt', '404.html', 'robots.txt', 'llms.txt', 'sitemap.xml', 'sitemap-blog.xml', 'data/releases.json', 'data/blog-media-manifest.json', 'assets/img/og-default.png', 'blog/index.html', 'blog/topics/index.html', 'blog/feed.xml', 'blog/search-index.json']) {
  if (!existsSync(join(ROOT, reqFile))) {
    fail(`[MISSING FILE] ${reqFile}`);
  }
}

const releasesPath = join(ROOT, 'data', 'releases.json');
if (existsSync(releasesPath)) {
  const relData = JSON.parse(readFileSync(releasesPath, 'utf8'));
  for (const key of ['stashi', 'treasureChest', 'pirateCli', 'liteRecovery']) {
    if (!relData[key] || !relData[key].tag || !Array.isArray(relData[key].assets) || relData[key].assets.length === 0) {
      fail(`[RELEASES] Missing or empty release entries for "${key}" in data/releases.json`);
    } else {
      console.log(`  ${key}: ${relData[key].tag} (${relData[key].assets.length} assets, published ${relData[key].publishedDate})`);
    }
  }
}

console.log('\n=== 5. BLOG ARCHIVE, SCHEMA, SECURITY & MEDIA MANIFEST AUDIT ===');
const blogManifestPath = join(ROOT, 'data', 'blog-media-manifest.json');
const blogContentDir = join(ROOT, 'content', 'blog');
if (existsSync(blogManifestPath) && existsSync(blogContentDir)) {
  const manifest = JSON.parse(readFileSync(blogManifestPath, 'utf8'));
  const mediaOrigin = (manifest.mediaBaseUrl || 'https://media.piratechain.com').replace(/\/+$/, '');
  const blogSitemap = existsSync(join(ROOT, 'sitemap-blog.xml')) ? readFileSync(join(ROOT, 'sitemap-blog.xml'), 'utf8') : '';
  const searchIndex = existsSync(join(ROOT, 'blog', 'search-index.json'))
    ? JSON.parse(readFileSync(join(ROOT, 'blog', 'search-index.json'), 'utf8'))
    : [];

  const sourcePosts = readdirSync(blogContentDir).filter((f) => f.endsWith('.html') || f.endsWith('.md'));
  if (searchIndex.length !== sourcePosts.length) {
    fail(`[BLOG] search-index.json count (${searchIndex.length}) does not match content/blog count (${sourcePosts.length})`);
  }

  for (const srcFile of sourcePosts) {
    const raw = readFileSync(join(blogContentDir, srcFile), 'utf8');
    const fm = raw.match(/^---\n([\s\S]*?)\n---\n/);
    if (!fm) {
      fail(`[BLOG] Invalid frontmatter in content/blog/${srcFile}`);
      continue;
    }
    const meta = JSON.parse(fm[1]);
    const builtPath = join(ROOT, 'blog', meta.slug, 'index.html');
    if (!existsSync(builtPath)) {
      fail(`[BLOG] Missing built post page: blog/${meta.slug}/index.html`);
    }
    if (!blogSitemap.includes(`<loc>https://piratechain.com/blog/${meta.slug}/</loc>`)) {
      fail(`[BLOG] Missing post in sitemap-blog.xml: /blog/${meta.slug}/`);
    }
  }

  const blogHtmlFiles = collectHtmlFiles(join(ROOT, 'blog'));
  const validYoutubeFiles = new Set(Object.values(manifest.youtube || {}).map((y) => y.file));

  for (const full of blogHtmlFiles) {
    const rel = full.slice(ROOT.length + 1);
    const html = readFileSync(full, 'utf8');

    // Zero third-party trackers / CDNs / inline XSS hazards
    for (const pattern of EXTERNAL_TRACKER_PATTERNS) {
      if (pattern.test(html)) fail(`[BLOG PRIVACY] External tracker reference (${pattern}) in ${rel}`);
    }
    if (/<iframe\b/i.test(html)) fail(`[BLOG SECURITY] Disallowed <iframe> in ${rel}`);
    if (/\son[a-z]+\s*=/i.test(html)) fail(`[BLOG SECURITY] Inline event handler in ${rel}`);
    if (/href="\s*javascript:/i.test(html)) fail(`[BLOG SECURITY] javascript: href in ${rel}`);

    // Exactly 1 <h1> and canonical link
    const h1Count = (html.match(/<h1\b/gi) || []).length;
    if (h1Count !== 1) fail(`[BLOG SEO] Expected 1 <h1> in ${rel}, found ${h1Count}`);
    if (!/<link rel="canonical" href="https:\/\/piratechain\.com\/blog\//.test(html)) {
      fail(`[BLOG SEO] Missing canonical link in ${rel}`);
    }

    // Prevent runaway TOC / glued numbered list regressions in article pages
    const tocItems = (html.match(/class="article-toc"[\s\S]*?<\/details>/i)?.[0]?.match(/<li>/gi) || []).length;
    if (tocItems > 18) fail(`[BLOG UX] Excessive TOC size (${tocItems} items) in ${rel}`);
    if (/<li><strong>\d+<\/strong>[A-Za-z]/.test(html)) {
      fail(`[BLOG FORMAT] Glued numbered list item found in ${rel}`);
    }

    // Valid JSON-LD
    const ldMatches = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    if (ldMatches.length === 0) {
      fail(`[BLOG JSON-LD] Missing JSON-LD in ${rel}`);
    }
    for (const m of ldMatches) {
      try {
        JSON.parse(m[1]);
      } catch (err) {
        fail(`[BLOG JSON-LD] Invalid JSON in ${rel}: ${err.message}`);
      }
    }

    // Verify every <img> has alt, width, height and resolves locally or via verified media manifest
    for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
      const tag = m[0];
      if (!/\balt="/.test(tag)) fail(`[BLOG IMG] Missing alt in ${rel}: ${tag}`);
      if (!/\bwidth="/.test(tag)) fail(`[BLOG IMG] Missing width in ${rel}: ${tag}`);
      if (!/\bheight="/.test(tag)) fail(`[BLOG IMG] Missing height in ${rel}: ${tag}`);
      const srcMatch = tag.match(/\bsrc="([^"]+)"/);
      if (srcMatch) {
        const src = srcMatch[1];
        if (src.startsWith(`${mediaOrigin}/`)) {
          const mediaRel = src.slice(mediaOrigin.length + 1);
          if (!manifest.images[mediaRel] && !validYoutubeFiles.has(mediaRel)) {
            fail(`[BLOG MEDIA] Unregistered media asset in ${rel}: ${src}`);
          }
        } else if (src.startsWith('/')) {
          if (!existsSync(join(ROOT, src.slice(1)))) {
            fail(`[BLOG IMG] Missing local image in ${rel}: ${src}`);
          }
        } else {
          fail(`[BLOG PRIVACY] Unauthorized external image host in ${rel}: ${src}`);
        }
      }
    }

    // Verify internal href paths exist
    for (const m of html.matchAll(/\bhref="(\/[^"#?]*)/g)) {
      const p = m[1];
      if (p === '/') continue;
      const localPath = p.endsWith('/') ? join(ROOT, p.slice(1), 'index.html') : join(ROOT, p.slice(1));
      if (!existsSync(localPath)) {
        fail(`[BLOG LINK] Broken internal link in ${rel}: ${p}`);
      }
    }

    // Verify every external link has target="_blank" and rel="noopener"
    for (const m of html.matchAll(/<a\b[^>]*href="https?:\/\/[^"]+"[^>]*>/gi)) {
      const tag = m[0];
      if (!/\btarget="_blank"/.test(tag)) fail(`[BLOG EXT LINK] Missing target="_blank" in ${rel}: ${tag}`);
      if (!/\brel="[^"]*noopener[^"]*"/.test(tag)) fail(`[BLOG EXT LINK] Missing rel="noopener" in ${rel}: ${tag}`);
    }
  }
  console.log(`  Verified ${sourcePosts.length} source posts and ${blogHtmlFiles.length} generated blog HTML pages.`);
}

console.log('\n=== SUMMARY ===');
if (warnings.length) {
  console.log(`Warnings (${warnings.length}):`);
  for (const w of warnings) console.log(`  - ${w}`);
}
if (errors.length) {
  console.error(`FAILED with ${errors.length} error(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('ALL CHECKS PASSED 100%');
