#!/usr/bin/env node
/**
 * Zero-Dependency Static Blog Generator for PirateChain.com (scripts/build-blog.mjs)
 *
 * Reads sanitized source posts from content/blog/*.html and image metadata from
 * data/blog-media-manifest.json, then emits:
 *   - /blog/index.html + /blog/page/2..N/index.html (static Tor-safe pagination)
 *   - /blog/topics/index.html + /blog/topics/<slug>/index.html (static topic hubs)
 *   - /blog/<slug>/index.html (all individual posts, preserving legacy WP URLs)
 *   - /blog/feed.xml (Atom 1.0 feed)
 *   - /blog/search-index.json (local index for progressive-enhancement search)
 *   - sitemap-blog.xml (dedicated blog sitemap with <lastmod>)
 *   - Injects 3 newest posts + ItemList JSON-LD into index.html
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const CONTENT_DIR = join(ROOT, 'content', 'blog');
const MANIFEST_PATH = join(ROOT, 'data', 'blog-media-manifest.json');
const BLOG_OUT = join(ROOT, 'blog');
const SITE_URL = 'https://piratechain.com';
const BLOG_REPO = (process.env.BLOG_REPO || 'techloverhd/piratechain.com').trim();
const FIRST_PAGE_POSTS = 11; // 1 full-width featured post + 10 grid cards (5 balanced pairs)
const POSTS_PER_PAGE = 10;   // 10 grid cards (5 balanced pairs) on pages 2..N

const TOPIC_DESCRIPTIONS = {
  'Monthly Updates': 'Monthly development recaps, community newsletters, quarterly summaries, and milestone progress reports.',
  Wallets: 'Guides, release notices, and updates for Stashi Wallet, Treasure Chest full node, CLI, paper, and legacy wallets.',
  'Ironwood & Upgrades': 'Protocol upgrades, the October 2026 Ironwood shielded pool activation, Sapling migration, and dPoW consensus milestones.',
  'Privacy & Technology': 'Technical deep dives into zk-SNARKs, mandatory shielded transactions, anonymity sets, dPoW, and cryptography.',
  'Exchanges & Swaps': 'Atomic swaps, decentralized exchanges, vARRR bridge updates, and lessons from centralized exchange delistings.',
  Mining: 'Equihash (200,9) mining guides, halving milestones, hashrate updates, and Komodo dPoW notary node elections.',
  'Ecosystem & Merchants': 'ARRRmada merchants, PiratePay, Pirate BTCPay, VPN integrations, and real-world private commerce adoption.',
  Security: 'Security audits, incident post-mortems, checksum verification guides, and wallet operational safety.',
  'Community & Events': 'Conferences including Anarchapulco, Monerotopia, and PorcFest, plus community crowdfunding and anniversaries.',
  Announcements: 'Official network launches, alliances, core team announcements, and project milestones.',
};

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function escapeXml(value) {
  return escapeHtml(value).replaceAll("'", '&apos;');
}

function formatDateLong(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function formatSeoTitle(title) {
  const suffix = ' | Pirate Chain';
  const clean = title.replace(/\s+/g, ' ').trim();
  if (clean.length + suffix.length <= 62) return `${clean}${suffix}`;
  const maxBase = 60 - suffix.length - 3;
  let cut = clean.slice(0, maxBase);
  const lastSpace = cut.lastIndexOf(' ');
  if (lastSpace > 24) cut = cut.slice(0, lastSpace);
  cut = cut.replace(/[,;:\-]+$/, '').trim();
  return `${cut}...${suffix}`;
}

function stripTags(html) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#123;/g, '{')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractYoutubeId(urlStr) {
  try {
    const u = new URL(urlStr);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    let id = null;
    if (u.hostname === 'youtu.be') {
      id = u.pathname.slice(1).replace(/\/$/, '');
    } else if (/^(?:(?:www|m)\.)?youtube(?:-nocookie)?\.com$/.test(u.hostname)) {
      id =
        u.pathname === '/watch'
          ? u.searchParams.get('v')
          : u.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function assertSafeBody(html, postId) {
  const forbidden = [
    { name: 'script tag', re: /<script\b/i },
    { name: 'style tag', re: /<style\b/i },
    { name: 'h1 heading inside body (use h2-h6)', re: /<h1\b/i },
    { name: 'iframe tag', re: /<iframe\b/i },
    { name: 'object/embed tag', re: /<(?:object|embed|applet)\b/i },
    { name: 'inline event handler', re: /\son[a-z]+\s*=/i },
    { name: 'javascript URL', re: /href\s*=\s*"\s*javascript:/i },
    { name: 'external image hotlink', re: /<img\b[^>]*src="https?:\/\/(?!media\.piratechain\.com\/)/i },
  ];
  for (const check of forbidden) {
    if (check.re.test(html)) {
      throw new Error(`Security/SEO check failed (${check.name}) in post ${postId}`);
    }
  }
}

function validatePostFrontmatter(meta, file) {
  const err = (msg) => {
    throw new Error(`Invalid frontmatter in content/blog/${file}: ${msg}`);
  };
  if (typeof meta.id !== 'string' || !/^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(meta.id)) {
    err('"id" must match YYYY-MM-DD-lowercase-slug');
  }
  if (typeof meta.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(meta.slug)) {
    err('"slug" must be lowercase alphanumeric kebab-case');
  }
  if (['page', 'topics', 'contributing'].includes(meta.slug)) {
    err(`"slug" "${meta.slug}" is a reserved blog route`);
  }
  if (typeof meta.title !== 'string' || !meta.title.trim() || meta.title.length > 140) {
    err('"title" must be a non-empty string up to 140 characters');
  }
  if (typeof meta.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(meta.date) || Number.isNaN(Date.parse(`${meta.date}T00:00:00Z`))) {
    err('"date" must be a valid YYYY-MM-DD date');
  }
  if (typeof meta.author !== 'string' || !meta.author.trim() || meta.author.length > 80) {
    err('"author" must be a non-empty string up to 80 characters');
  }
  if (typeof meta.excerpt !== 'string' || !meta.excerpt.trim() || meta.excerpt.length > 500) {
    err('"excerpt" must be a non-empty string up to 500 characters');
  }
  if (typeof meta.metaDescription !== 'string' || !meta.metaDescription.trim() || meta.metaDescription.length > 165) {
    err('"metaDescription" must be a non-empty string up to 165 characters');
  }
  if (!Array.isArray(meta.topics) || meta.topics.length < 1 || meta.topics.length > 3) {
    err('"topics" must be an array of 1 to 3 canonical topics');
  }
  const validTopics = new Set(Object.keys(TOPIC_DESCRIPTIONS));
  for (const topic of meta.topics) {
    if (!validTopics.has(topic)) {
      err(`unknown topic "${topic}". Allowed: ${[...validTopics].join(', ')}`);
    }
  }
}

function probeLocalImageDims(absPath) {
  if (!existsSync(absPath)) return null;
  const buf = readFileSync(absPath);
  if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
    }
  }
  if (buf.length >= 24 && buf.toString('hex', 0, 8) === '89504e470d0a1a0a') {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = buf.readUInt16BE(i + 2);
      if (len < 2) break;
      i += 2 + len;
    }
  }
  return null;
}

function renderInlineMarkdown(text) {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
    const cleanSrc = src.startsWith('media://') || src.startsWith('/assets/img/') ? src : `media://${src.replace(/^\/+/, '')}`;
    return `<img src="${cleanSrc}" alt="${alt}">`;
  });
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*|mailto:[^)\s]+)\)/g, '<a href="$2">$1</a>');
  return out;
}

function markdownToHtml(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inCode = false;
  let codeLines = [];
  let listTag = '';
  let para = [];

  const flushPara = () => {
    if (!para.length) return;
    const text = para.join(' ').trim();
    para = [];
    if (!text) return;
    if (/^!\[[^\]]*\]\([^)\s]+\)$/.test(text)) {
      out.push(renderInlineMarkdown(text));
    } else {
      out.push(`<p>${renderInlineMarkdown(text)}</p>`);
    }
  };
  const closeList = () => {
    if (listTag) {
      out.push(`</${listTag}>`);
      listTag = '';
    }
  };

  for (const rawLine of lines) {
    if (rawLine.startsWith('```')) {
      flushPara();
      closeList();
      if (inCode) {
        out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(rawLine);
      continue;
    }
    const line = rawLine.trim();
    if (!line) {
      flushPara();
      closeList();
      continue;
    }
    if (/^---+$/.test(line)) {
      flushPara();
      closeList();
      out.push('<hr>');
      continue;
    }
    if (/^#\s+/.test(line)) {
      throw new Error('Do not use top-level "# " H1 headings inside Markdown post bodies; use "## " for section headings.');
    }
    const hMatch = line.match(/^(#{2,6})\s+(.+)$/);
    if (hMatch) {
      flushPara();
      closeList();
      const lvl = hMatch[1].length;
      out.push(`<h${lvl}>${renderInlineMarkdown(hMatch[2])}</h${lvl}>`);
      continue;
    }
    if (line.startsWith('> ')) {
      flushPara();
      closeList();
      out.push(`<blockquote>${renderInlineMarkdown(line.slice(2))}</blockquote>`);
      continue;
    }
    const ulMatch = line.match(/^[-*]\s+(.+)$/);
    if (ulMatch) {
      flushPara();
      if (listTag !== 'ul') {
        closeList();
        out.push('<ul>');
        listTag = 'ul';
      }
      out.push(`<li>${renderInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }
    const olMatch = line.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      flushPara();
      if (listTag !== 'ol') {
        closeList();
        out.push('<ol>');
        listTag = 'ol';
      }
      out.push(`<li>${renderInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }
    closeList();
    para.push(line);
  }
  flushPara();
  closeList();
  return out.join('\n');
}

function resolveImageUrl(relKey, manifest, mediaBaseUrl) {
  const cleanKey = relKey.replace(/^\/assets\/img\//, '').replace(/^\/+/, '');
  const entry = manifest.images[cleanKey];
  if (entry) {
    const url = entry.local ? `/assets/img/${cleanKey}` : `${mediaBaseUrl}/${cleanKey}`;
    const absoluteUrl = entry.local ? `${SITE_URL}/assets/img/${cleanKey}` : `${mediaBaseUrl}/${cleanKey}`;
    return { url, absoluteUrl, width: entry.width, height: entry.height, local: entry.local };
  }
  const localPath = join(ROOT, 'assets', 'img', cleanKey);
  const localDims = probeLocalImageDims(localPath);
  if (localDims) {
    return {
      url: `/assets/img/${cleanKey}`,
      absoluteUrl: `${SITE_URL}/assets/img/${cleanKey}`,
      width: localDims.width,
      height: localDims.height,
      local: true,
    };
  }
  throw new Error(`Image missing from data/blog-media-manifest.json and assets/img/: ${relKey}`);
}

function enhanceBodyHtml(rawBody, post, manifest, mediaBaseUrl) {
  assertSafeBody(rawBody, post.id);

  // 1. Resolve media:// references and inject exact width, height, lazy loading, async decoding
  let html = rawBody.replace(/<img\b([^>]*)src="media:\/\/([^"]+)"([^>]*)>/gi, (full, before, relKey, after) => {
    const info = resolveImageUrl(relKey, manifest, mediaBaseUrl);
    const attrs = `${before}${after}`;
    const isEmoji = /class="[^"]*article-emoji/.test(attrs);
    const hasWidth = /\bwidth="/i.test(attrs);
    const hasHeight = /\bheight="/i.test(attrs);
    const hasLoading = /\bloading="/i.test(attrs);
    const hasDecoding = /\bdecoding="/i.test(attrs);
    const dims = `${hasWidth ? '' : ` width="${info.width}"`}${hasHeight ? '' : ` height="${info.height}"`}`;
    const perf = `${hasLoading ? '' : ' loading="lazy"'}${hasDecoding ? '' : ' decoding="async"'}`;
    const extra = isEmoji ? '' : perf;
    return `<img${before}src="${escapeHtml(info.url)}"${after}${dims}${extra}>`;
  });

  // 2. Enforce target="_blank" and rel="noopener noreferrer" on all external links
  html = html.replace(/<a\b([^>]*href="https?:\/\/[^"]+"[^>]*)>/gi, (full, attrs) => {
    let out = attrs;
    if (!/\btarget="/i.test(out)) {
      out += ' target="_blank"';
    }
    if (!/\brel="/i.test(out)) {
      out += ' rel="noopener noreferrer"';
    } else if (!/noopener/i.test(out)) {
      out = out.replace(/rel="([^"]*)"/i, 'rel="$1 noopener noreferrer"');
    }
    return `<a${out}>`;
  });

  // 3. Upgrade tables to site's responsive .table-wrap + .data-table styling
  html = html.replace(/<div class="article-table">\s*<table>/gi, '<div class="table-wrap"><table class="data-table">');

  // 4. Build-time YouTube video preview cards using cached thumbnails on media.piratechain.com
  html = html.replace(
    /<p class="article-video">\s*<a\b([^>]*href="(https?:\/\/[^"]+)"[^>]*)>([\s\S]*?)<\/a>\s*<\/p>/gi,
    (full, _attrs, href, innerText) => {
      const cleanHref = href.replaceAll('&amp;', '&');
      const ytId = extractYoutubeId(cleanHref);
      const ytMeta = ytId ? manifest.youtube[ytId] : null;
      const titleText = stripTags(innerText) || 'Watch video on YouTube';
      if (!ytMeta) {
        return `<p class="article-video"><a href="${escapeHtml(cleanHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(titleText)}</a></p>`;
      }
      const thumbSrc = `${mediaBaseUrl}/${ytMeta.file}`;
      return `<div class="article-video-card">
        <a class="article-video-link" href="${escapeHtml(cleanHref)}" target="_blank" rel="noopener noreferrer">
          <span class="article-video-thumb">
            <img src="${escapeHtml(thumbSrc)}" alt="" width="${ytMeta.width}" height="${ytMeta.height}" loading="lazy" decoding="async">
            <span class="article-video-play" aria-hidden="true"><span>&#9654;</span></span>
          </span>
          <span class="article-video-info">
            <span class="article-video-kicker">YouTube Video</span>
            <span class="article-video-title">${escapeHtml(titleText)}</span>
            <span class="article-video-note">Opens externally on YouTube. No third-party player loaded.</span>
          </span>
        </a>
      </div>`;
    }
  );

  // 5. Generate anchor IDs on <h2> sections and build a clean TOC for articles with 4 to 18 top-level <h2> sections
  const sections = [];
  const withAnchors = html.replace(/<h2>([\s\S]*?)<\/h2>/gi, (full, inner) => {
    const text = stripTags(inner);
    if (!text) return full;
    const slug = slugify(text).slice(0, 68).replace(/-+$/, '');
    const id = `section-${sections.length + 1}${slug ? `-${slug}` : ''}`;
    sections.push({ id, title: text });
    return `<h2 id="${id}">${inner}</h2>`;
  });

  const finalHtml = sections.length >= 2 ? withAnchors : html;
  const tocSections = sections.length >= 4 && sections.length <= 18 ? sections : [];
  assertSafeBody(finalHtml, post.id);
  return { html: finalHtml, tocSections };
}

function renderHeader(activeNav = 'blog') {
  const navItems = [
    { href: '/wallets/', label: 'Wallets', id: 'wallets' },
    { href: '/technology/', label: 'Technology', id: 'technology' },
    { href: '/exchanges/', label: 'Buy & Swap', id: 'exchanges' },
    { href: '/mining/', label: 'Mining', id: 'mining' },
    { href: '/ironwood/', label: 'Ironwood', id: 'ironwood' },
    { href: '/ecosystem/', label: 'Ecosystem', id: 'ecosystem' },
    { href: '/blog/', label: 'Blog', id: 'blog' },
    { href: '/donate/', label: 'Donate', id: 'donate' },
  ];
  const links = navItems
    .map((item) => `<a href="${item.href}"${item.id === activeNav ? ' aria-current="page"' : ''}>${escapeHtml(item.label)}</a>`)
    .join('\n        ');
  const mobileLinks = navItems
    .map((item) => `<a href="${item.href}"${item.id === activeNav ? ' aria-current="page"' : ''}>${escapeHtml(item.label)}</a>`)
    .join('\n          ');

  return `  <header class="site-header">
    <div class="shell header-inner">
      <a class="brand" href="/" aria-label="Pirate Chain home">
        <img src="/assets/img/pirate-p.svg" alt="" width="28" height="28">
        <span>Pirate Chain</span>
      </a>

      <nav class="primary-nav" aria-label="Primary">
        ${links}
      </nav>

      <div class="header-cta">
        <a class="button button-gold button-sm" href="/wallets/">Get Wallet</a>
      </div>

      <details class="mobile-nav">
        <summary aria-label="Toggle navigation menu">
          <svg class="icon-menu" width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
          <svg class="icon-close" width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </summary>
        <nav class="mobile-nav-panel" aria-label="Mobile navigation">
          ${mobileLinks}
          <div class="mobile-nav-divider" aria-hidden="true"></div>
          <a href="/comparisons/pirate-chain-vs-monero/">ARRR vs Monero</a>
          <a href="/comparisons/pirate-chain-vs-zcash/">ARRR vs Zcash</a>
          <a class="button button-gold button-sm" href="/wallets/">Download Wallet</a>
        </nav>
      </details>
    </div>
  </header>`;
}

function renderFooter() {
  return `  <footer class="site-footer">
    <div class="shell">
      <div class="footer-grid">
        <div class="footer-brand">
          <a class="brand" href="/">
            <img src="/assets/img/pirate-p.svg" alt="" width="28" height="28" loading="lazy">
            <span>Pirate Chain</span>
          </a>
          <p>Open-source, proof-of-work privacy cryptocurrency enforcing mandatory shielded transactions with zk-SNARKs, the Ironwood shielded pool, and dPoW 51% attack protection.</p>
        </div>

        <div class="footer-col">
          <h3>Network</h3>
          <ul>
            <li><a href="/technology/">Privacy Architecture</a></li>
            <li><a href="/ironwood/">Ironwood Upgrade</a></li>
            <li><a href="/mining/">Mining &amp; Tokenomics</a></li>
            <li><a href="/faq/">FAQ</a></li>
            <li><a href="https://explorer.piratechain.com/" target="_blank" rel="noopener noreferrer">Block Explorer</a></li>
            <li><a href="https://pirate.watch" target="_blank" rel="noopener noreferrer">Network Monitor</a></li>
          </ul>
        </div>

        <div class="footer-col">
          <h3>Wallets &amp; Swaps</h3>
          <ul>
            <li><a href="/wallets/#stashi">Stashi Wallet</a></li>
            <li><a href="/wallets/#treasure-chest">Treasure Chest</a></li>
            <li><a href="/wallets/#cli">Pirate CLI &amp; Paper</a></li>
            <li><a href="/exchanges/">Buy &amp; Swap ARRR</a></li>
            <li><a href="/exchanges/#varrr">vARRR Bridge</a></li>
          </ul>
        </div>

        <div class="footer-col">
          <h3>Compare &amp; Ecosystem</h3>
          <ul>
            <li><a href="/blog/">Blog &amp; Updates</a></li>
            <li><a href="/comparisons/pirate-chain-vs-monero/">Pirate Chain vs Monero</a></li>
            <li><a href="/comparisons/pirate-chain-vs-zcash/">Pirate Chain vs Zcash</a></li>
            <li><a href="/ecosystem/">Merchants &amp; Ecosystem</a></li>
            <li><a href="/donate/">Donate &amp; Crowdfunding</a></li>
            <li><a href="https://github.com/PirateNetwork/pirate-docs/blob/master/assets/whitepaper/Pirate_Chain_White_Paper.pdf" target="_blank" rel="noopener noreferrer">Whitepaper (PDF)</a></li>
          </ul>
        </div>

        <div class="footer-col">
          <h3>Project &amp; Legal</h3>
          <ul>
            <li><a href="/about/">About Pirate Chain</a></li>
            <li><a href="/contact/">Contact &amp; Security</a></li>
            <li><a href="/brand/">Brand &amp; Press Kit</a></li>
            <li><a href="/privacy/">Privacy Policy</a></li>
            <li><a href="/terms/">Terms of Use</a></li>
            <li><a href="https://github.com/PirateNetwork" target="_blank" rel="noopener noreferrer">GitHub Organization</a></li>
          </ul>
        </div>
      </div>

      <div class="footer-bottom">
        <div class="footer-motto">
          <img src="/assets/img/pirate.svg" alt="" width="24" height="24" loading="lazy">
          <span>Privacy is a human right. Fair launch since August 29, 2018.</span>
        </div>

        <div class="footer-credit">Website crafted by <a href="https://techloverhd.com/" target="_blank" rel="nofollow noopener">TechLoverHD</a></div>

        <div class="footer-socials" aria-label="Official community channels">
          <a href="https://github.com/PirateNetwork" target="_blank" rel="noopener noreferrer" aria-label="Pirate Chain on GitHub">
            <img src="/assets/img/icons/github.svg" alt="" width="16" height="16" loading="lazy">
          </a>
          <a href="/discord/" target="_blank" rel="noopener noreferrer" aria-label="Pirate Chain on Discord">
            <img src="/assets/img/icons/discord.svg" alt="" width="16" height="16" loading="lazy">
          </a>
          <a href="https://t.me/piratechain" target="_blank" rel="noopener noreferrer" aria-label="Pirate Chain on Telegram">
            <img src="/assets/img/icons/telegram.svg" alt="" width="16" height="16" loading="lazy">
          </a>
          <a href="https://x.com/PirateChain" target="_blank" rel="noopener noreferrer" aria-label="Pirate Chain on X">
            <img src="/assets/img/icons/x-twitter.svg" alt="" width="16" height="16" loading="lazy">
          </a>
          <a href="https://www.youtube.com/@PirateChain" target="_blank" rel="noopener noreferrer" aria-label="Pirate Chain on YouTube">
            <img src="/assets/img/icons/youtube-play.svg" alt="" width="16" height="16" loading="lazy">
          </a>
        </div>
      </div>
    </div>
  </footer>`;
}

function renderDocument({
  title,
  socialTitle,
  description,
  canonicalUrl,
  ogType = 'website',
  ogImage = `${SITE_URL}/assets/img/og-default.png`,
  ogImageWidth = 1200,
  ogImageHeight = 630,
  articleMeta = '',
  prevUrl = '',
  nextUrl = '',
  jsonLd,
  mainHtml,
  extraScripts = '',
}) {
  const ogTitle = socialTitle || title;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  ${prevUrl ? `<link rel="prev" href="${escapeHtml(prevUrl)}">\n  ` : ''}${nextUrl ? `<link rel="next" href="${escapeHtml(nextUrl)}">\n  ` : ''}<link rel="alternate" type="application/atom+xml" title="Pirate Chain Blog Atom Feed" href="/blog/feed.xml">
  <meta name="theme-color" content="#101111">
  <meta property="og:type" content="${escapeHtml(ogType)}">
  <meta property="og:site_name" content="Pirate Chain">
  <meta property="og:title" content="${escapeHtml(ogTitle)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:image" content="${escapeHtml(ogImage)}">
  <meta property="og:image:width" content="${ogImageWidth}">
  <meta property="og:image:height" content="${ogImageHeight}">
  ${articleMeta}<meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@PirateChain">
  <meta name="twitter:title" content="${escapeHtml(ogTitle)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(ogImage)}">
  <link rel="icon" type="image/svg+xml" href="/assets/img/pirate-favicon.svg">
  <link rel="preload" href="/assets/fonts/inter.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/assets/fonts/ibm-plex-mono.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/assets/css/tokens.css">
  <link rel="stylesheet" href="/assets/css/base.css">
  <link rel="stylesheet" href="/assets/css/layout.css">
  <link rel="stylesheet" href="/assets/css/components.css">
  <link rel="stylesheet" href="/assets/css/blog.css">
  <script type="application/ld+json">
${JSON.stringify(jsonLd, null, 2)}
  </script>
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to main content</a>

${renderHeader('blog')}

  <main id="main-content">
${mainHtml}
  </main>

${renderFooter()}

  <script defer src="/assets/js/main.js"></script>
${extraScripts}</body>
</html>
`;
}

function renderCard(post, { headingTag = 'h3', eager = false } = {}) {
  const mediaHtml = post.coverInfo
    ? `<a class="blog-card-media" href="${post.url}" aria-hidden="true" tabindex="-1">
        <img src="${escapeHtml(post.coverInfo.url)}" alt="" width="${post.coverInfo.width}" height="${post.coverInfo.height}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">
      </a>`
    : `<a class="blog-card-media blog-card-media-placeholder" href="${post.url}" aria-hidden="true" tabindex="-1">
        <img src="/assets/img/pirate-p.svg" alt="" width="72" height="72" loading="lazy" decoding="async">
      </a>`;

  const badges = post.topics
    .slice(0, 2)
    .map((t) => `<a class="badge" href="/blog/topics/${slugify(t)}/">${escapeHtml(t)}</a>`)
    .join('');

  return `<article class="blog-card">
      ${mediaHtml}
      <div class="blog-card-body">
        <div class="blog-meta-row">
          <time datetime="${post.date}">${escapeHtml(post.dateLabel)}</time>
          <span class="blog-meta-sep" aria-hidden="true">/</span>
          <span>${escapeHtml(post.author)}</span>
          <span class="blog-meta-sep" aria-hidden="true">/</span>
          <span>${post.readingMinutes} min read</span>
        </div>
        <${headingTag}><a href="${post.url}">${escapeHtml(post.title)}</a></${headingTag}>
        <p class="blog-card-excerpt">${escapeHtml(post.excerpt)}</p>
        <div class="blog-card-footer">
          <div class="badge-row">${badges}</div>
          <a class="text-link" href="${post.url}" aria-label="Read ${escapeHtml(post.title)}">Read article</a>
        </div>
      </div>
    </article>`;
}

function renderFeaturedCard(post) {
  const mediaHtml = post.coverInfo
    ? `<a class="blog-card-media" href="${post.url}" aria-hidden="true" tabindex="-1">
        <img src="${escapeHtml(post.coverInfo.url)}" alt="" width="${post.coverInfo.width}" height="${post.coverInfo.height}" fetchpriority="high" decoding="async">
      </a>`
    : `<a class="blog-card-media blog-card-media-placeholder" href="${post.url}" aria-hidden="true" tabindex="-1">
        <img src="/assets/img/pirate-p.svg" alt="" width="72" height="72" decoding="async">
      </a>`;

  const badges = post.topics
    .map((t) => `<a class="badge badge-gold" href="/blog/topics/${slugify(t)}/">${escapeHtml(t)}</a>`)
    .join('');

  return `<article class="blog-featured">
      ${mediaHtml}
      <div class="blog-featured-body">
        <div class="blog-meta-row">
          <span class="badge badge-gold">Latest Post</span>
          <time datetime="${post.date}">${escapeHtml(post.dateLabel)}</time>
          <span class="blog-meta-sep" aria-hidden="true">/</span>
          <span>${escapeHtml(post.author)}</span>
          <span class="blog-meta-sep" aria-hidden="true">/</span>
          <span>${post.readingMinutes} min read</span>
        </div>
        <h2><a href="${post.url}">${escapeHtml(post.title)}</a></h2>
        <p class="blog-card-excerpt">${escapeHtml(post.excerpt)}</p>
        <div class="badge-row">${badges}</div>
        <div class="card-actions" style="padding-top: 0.25rem;">
          <a class="button button-gold button-sm" href="${post.url}">Read Full Article</a>
        </div>
      </div>
    </article>`;
}

function renderTopicPills(topicCounts, activeSlug = '') {
  const allActive = activeSlug === '' ? ' aria-current="page"' : '';
  const totalCount = topicCounts._total;
  const items = [
    `<a class="topic-pill" href="/blog/"${allActive}>All Posts <span class="topic-pill-count">${totalCount}</span></a>`,
    ...topicCounts.list.map(
      (t) =>
        `<a class="topic-pill" href="/blog/topics/${t.slug}/"${activeSlug === t.slug ? ' aria-current="page"' : ''}>${escapeHtml(t.name)} <span class="topic-pill-count">${t.count}</span></a>`
    ),
  ];
  return `<nav class="topic-pills" aria-label="Blog topics">\n      ${items.join('\n      ')}\n    </nav>`;
}

function pageHref(pageNum) {
  return pageNum <= 1 ? '/blog/' : `/blog/page/${pageNum}/`;
}

function renderPagination(currentPage, totalPages) {
  if (totalPages <= 1) return '';
  const prevLink =
    currentPage > 1
      ? `<a class="blog-page-link" href="${pageHref(currentPage - 1)}" rel="prev">Previous</a>`
      : `<span class="blog-page-link is-disabled" aria-disabled="true">Previous</span>`;
  const nextLink =
    currentPage < totalPages
      ? `<a class="blog-page-link" href="${pageHref(currentPage + 1)}" rel="next">Next</a>`
      : `<span class="blog-page-link is-disabled" aria-disabled="true">Next</span>`;

  const nums = [];
  for (let i = 1; i <= totalPages; i++) {
    nums.push(
      `<a class="blog-page-link" href="${pageHref(i)}"${i === currentPage ? ' aria-current="page"' : ''}>${i}</a>`
    );
  }

  return `<nav class="blog-pagination" aria-label="Blog pagination">
      ${prevLink}
      <div class="blog-page-numbers">${nums.join('')}</div>
      ${nextLink}
    </nav>`;
}

function renderSearchControls(topicCounts, years) {
  const topicOptions = topicCounts.list
    .map((t) => `<option value="${escapeHtml(t.name)}">${escapeHtml(t.name)} (${t.count})</option>`)
    .join('');
  const yearOptions = years.map((y) => `<option value="${y}">${y}</option>`).join('');

  return `<div class="blog-controls" id="blog-controls" data-search-index="/blog/search-index.json" role="search" aria-label="Search blog archive" hidden>
      <div class="field">
        <label for="blog-search-input">Search archive</label>
        <input id="blog-search-input" type="search" placeholder="Filter by title, topic, or author..." autocomplete="off">
      </div>
      <div class="field">
        <label for="blog-topic-select">Topic</label>
        <select id="blog-topic-select">
          <option value="">All topics</option>
          ${topicOptions}
        </select>
      </div>
      <div class="field">
        <label for="blog-year-select">Year</label>
        <select id="blog-year-select">
          <option value="">All years</option>
          ${yearOptions}
        </select>
      </div>
      <button type="button" class="button button-outline button-sm" id="blog-clear-btn">Reset</button>
    </div>
    <div class="blog-search-status" id="blog-search-status" hidden>
      <span id="blog-search-count" role="status" aria-live="polite"></span>
    </div>`;
}

function renderHomeBlogStrip(latestPosts) {
  const cards = latestPosts
    .map((post) => renderCard(post, { headingTag: 'h3', eager: false }))
    .join('\n      ');
  return `<div class="grid-3">
      ${cards}
    </div>`;
}

function updateHomePage(latestPosts) {
  const homePath = join(ROOT, 'index.html');
  if (!existsSync(homePath)) return;
  let html = readFileSync(homePath, 'utf8');

  const start = '<!-- AUTO-BLOG:HOME-LATEST:START -->';
  const end = '<!-- AUTO-BLOG:HOME-LATEST:END -->';
  const sIdx = html.indexOf(start);
  const eIdx = html.indexOf(end);
  if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
    html = `${html.slice(0, sIdx + start.length)}\n    ${renderHomeBlogStrip(latestPosts)}\n    ${html.slice(eIdx)}`;
  }

  // Update ItemList JSON-LD for latest blog posts in index.html
  html = html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/, (full, rawJson) => {
    try {
      const parsed = JSON.parse(rawJson);
      if (!Array.isArray(parsed['@graph'])) return full;
      const itemList = {
        '@type': 'ItemList',
        '@id': `${SITE_URL}/#latest-blog-posts`,
        name: 'Latest Pirate Chain Blog Updates',
        itemListElement: latestPosts.map((p, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: p.title,
          url: p.canonicalUrl,
        })),
      };
      const existingIdx = parsed['@graph'].findIndex((n) => n['@id'] === `${SITE_URL}/#latest-blog-posts`);
      if (existingIdx >= 0) parsed['@graph'][existingIdx] = itemList;
      else parsed['@graph'].push(itemList);
      return `<script type="application/ld+json">\n${JSON.stringify(parsed, null, 2)}\n  </script>`;
    } catch {
      return full;
    }
  });

  writeFileSync(homePath, html, 'utf8');
}

function buildAtomFeed(posts) {
  const latest = posts.slice(0, 30);
  const updated = `${latest[0]?.date || new Date().toISOString().slice(0, 10)}T00:00:00Z`;
  const entries = latest
    .map((p) => {
      const thumb = p.coverInfo
        ? `\n    <link rel="enclosure" type="image/webp" href="${escapeXml(p.coverInfo.absoluteUrl)}"/>`
        : '';
      const cats = p.topics
        .map((t) => `\n    <category term="${escapeXml(slugify(t))}" label="${escapeXml(t)}"/>`)
        .join('');
      const fullHtml = `<p>${escapeHtml(p.excerpt)}</p>\n${p.bodyHtml}`;
      return `  <entry>
    <title>${escapeXml(p.title)}</title>
    <link href="${escapeXml(p.canonicalUrl)}" rel="alternate" type="text/html"/>
    <id>${escapeXml(p.canonicalUrl)}</id>
    <published>${p.date}T00:00:00Z</published>
    <updated>${p.date}T00:00:00Z</updated>
    <author><name>${escapeXml(p.author)}</name></author>
    <summary type="text">${escapeXml(p.excerpt)}</summary>
    <content type="html">${escapeXml(fullHtml)}</content>${cats}${thumb}
  </entry>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Pirate Chain (ARRR) Blog</title>
  <subtitle>Official protocol updates, Ironwood milestones, wallet releases, and privacy research from Pirate Chain.</subtitle>
  <link href="${SITE_URL}/blog/feed.xml" rel="self" type="application/atom+xml"/>
  <link href="${SITE_URL}/blog/" rel="alternate" type="text/html"/>
  <id>${SITE_URL}/blog/feed.xml</id>
  <updated>${updated}</updated>
  <icon>${SITE_URL}/assets/img/pirate-favicon.svg</icon>
${entries}
</feed>
`;
}

function buildBlogSitemap(posts, topicCounts) {
  const newestDate = posts[0]?.date || new Date().toISOString().slice(0, 10);
  const urls = [
    { loc: `${SITE_URL}/blog/`, lastmod: newestDate, changefreq: 'weekly', priority: '0.9' },
    { loc: `${SITE_URL}/blog/topics/`, lastmod: newestDate, changefreq: 'monthly', priority: '0.7' },
    ...topicCounts.list.map((t) => ({
      loc: `${SITE_URL}/blog/topics/${t.slug}/`,
      lastmod: t.latestDate,
      changefreq: 'monthly',
      priority: '0.65',
    })),
    ...posts.map((p) => ({
      loc: p.canonicalUrl,
      lastmod: p.date,
      changefreq: p.archived ? 'yearly' : 'monthly',
      priority: p.archived ? '0.6' : '0.8',
    })),
  ];

  const rows = urls
    .map(
      (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${rows}
</urlset>
`;
}

function main() {
  if (!existsSync(CONTENT_DIR)) {
    throw new Error(`Missing source directory: ${CONTENT_DIR}`);
  }
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  const mediaBaseUrl = (process.env.MEDIA_BASE_URL || manifest.mediaBaseUrl || 'https://media.piratechain.com').replace(/\/+$/, '');

  const files = readdirSync(CONTENT_DIR)
    .filter((f) => f.endsWith('.html') || f.endsWith('.md'))
    .sort();

  const posts = [];
  const seenSlugs = new Set();

  for (const file of files) {
    const raw = readFileSync(join(CONTENT_DIR, file), 'utf8');
    const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!match) throw new Error(`Invalid frontmatter in content/blog/${file}`);
    const meta = JSON.parse(match[1]);
    validatePostFrontmatter(meta, file);
    const rawContent = match[2].trim();
    if (!rawContent) throw new Error(`Empty article body in content/blog/${file}`);
    const rawBody = file.endsWith('.md') ? markdownToHtml(rawContent) : rawContent;

    if (!meta.slug || seenSlugs.has(meta.slug)) {
      throw new Error(`Missing or duplicate slug "${meta.slug}" in ${file}`);
    }
    seenSlugs.add(meta.slug);

    const coverInfo = meta.cover ? resolveImageUrl(meta.cover, manifest, mediaBaseUrl) : null;
    const { html: bodyHtml, tocSections } = enhanceBodyHtml(rawBody, meta, manifest, mediaBaseUrl);
    const plainText = `${meta.excerpt} ${stripTags(bodyHtml)}`;
    const wordCount = plainText.split(/\s+/).filter(Boolean).length;
    const readingMinutes = Math.max(1, Math.round(wordCount / 220));

    posts.push({
      ...meta,
      sourceFile: file,
      url: `/blog/${meta.slug}/`,
      canonicalUrl: `${SITE_URL}/blog/${meta.slug}/`,
      dateLabel: formatDateLong(meta.date),
      year: meta.date.slice(0, 4),
      coverInfo,
      bodyHtml,
      tocSections,
      wordCount,
      readingMinutes,
    });
  }

  // Sort newest first (date descending, then id descending)
  posts.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  // Build topic statistics
  const topicMap = new Map();
  for (const post of posts) {
    for (const topic of post.topics) {
      const slug = slugify(topic);
      if (!topicMap.has(slug)) {
        topicMap.set(slug, { name: topic, slug, posts: [], latestDate: post.date });
      }
      topicMap.get(slug).posts.push(post);
    }
  }
  const topicList = [...topicMap.values()]
    .map((t) => ({ name: t.name, slug: t.slug, count: t.posts.length, latestDate: t.latestDate, posts: t.posts }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const topicCounts = { _total: posts.length, list: topicList };
  const years = [...new Set(posts.map((p) => p.year))].sort((a, b) => b.localeCompare(a));

  // Clean and recreate /blog/
  rmSync(BLOG_OUT, { recursive: true, force: true });
  mkdirSync(BLOG_OUT, { recursive: true });

  // 1. Write all individual post pages (/blog/<slug>/index.html)
  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    const newerPost = i > 0 ? posts[i - 1] : null;
    const olderPost = i < posts.length - 1 ? posts[i + 1] : null;

    const seoTitle = formatSeoTitle(post.title);
    const ogImg = post.coverInfo ? post.coverInfo.absoluteUrl : `${SITE_URL}/assets/img/og-default.png`;
    const ogW = post.coverInfo ? post.coverInfo.width : 1200;
    const ogH = post.coverInfo ? post.coverInfo.height : 630;

    const articleMeta = [
      `<meta property="article:published_time" content="${post.date}T00:00:00Z">`,
      `<meta property="article:author" content="${escapeHtml(post.author)}">`,
      post.topics[0] ? `<meta property="article:section" content="${escapeHtml(post.topics[0])}">` : '',
      ...post.topics.map((t) => `<meta property="article:tag" content="${escapeHtml(t)}">`),
    ]
      .filter(Boolean)
      .join('\n  ') + '\n  ';

    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
            { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog/` },
            { '@type': 'ListItem', position: 3, name: post.title, item: post.canonicalUrl },
          ],
        },
        {
          '@type': 'BlogPosting',
          '@id': `${post.canonicalUrl}#article`,
          headline: post.title,
          description: post.metaDescription,
          datePublished: `${post.date}T00:00:00Z`,
          dateModified: `${post.date}T00:00:00Z`,
          inLanguage: 'en',
          wordCount: post.wordCount,
          articleSection: post.topics[0] || 'Updates',
          keywords: post.topics.join(', '),
          mainEntityOfPage: { '@type': 'WebPage', '@id': post.canonicalUrl },
          author: { '@type': 'Person', name: post.author },
          publisher: { '@id': `${SITE_URL}/#organization` },
          image: {
            '@type': 'ImageObject',
            url: ogImg,
            width: ogW,
            height: ogH,
          },
        },
      ],
    };

    const topicBadges = post.topics
      .map((t) => `<a class="badge badge-gold" href="/blog/topics/${slugify(t)}/">${escapeHtml(t)}</a>`)
      .join('');

    const archiveNotice = post.archived
      ? `<aside class="callout callout-warn" aria-label="Historical archive notice" style="margin-bottom: 1.75rem;">
          <p class="callout-title">Historical Archive (${post.year})</p>
          <p>This article is preserved for historical context. Legacy wallets, exchanges, or third-party links mentioned here may be retired. For current software and swaps, use the verified <a href="/wallets/">Wallets</a> and <a href="/exchanges/">Buy &amp; Swap</a> pages.</p>
        </aside>`
      : '';

    const coverHtml = post.coverInfo
      ? `<figure class="article-cover">
          <img src="${escapeHtml(post.coverInfo.url)}" alt="${escapeHtml(post.coverAlt)}" width="${post.coverInfo.width}" height="${post.coverInfo.height}" fetchpriority="high" decoding="async">
        </figure>`
      : '';

    const tocHtml =
      post.tocSections.length > 0
        ? `<details class="article-toc">
          <summary>In This Article (${post.tocSections.length} sections)</summary>
          <nav aria-label="Table of contents">
            <ol>
              ${post.tocSections.map((s) => `<li><a href="#${s.id}">${escapeHtml(s.title)}</a></li>`).join('\n              ')}
            </ol>
          </nav>
        </details>`
        : '';

    const mediumNote =
      post.source === 'medium' && post.mediumUrl
        ? `<a class="text-link" href="${escapeHtml(post.mediumUrl)}" target="_blank" rel="noopener noreferrer">Originally syndicated on Medium</a>`
        : '';

    const pagerHtml = `<nav class="article-pager" aria-label="Adjacent articles">
          ${
            olderPost
              ? `<a class="article-pager-card" href="${olderPost.url}">
            <span class="article-pager-label">Older Article</span>
            <span class="article-pager-title">${escapeHtml(olderPost.title)}</span>
          </a>`
              : '<div></div>'
          }
          ${
            newerPost
              ? `<a class="article-pager-card article-pager-card-next" href="${newerPost.url}">
            <span class="article-pager-label">Newer Article</span>
            <span class="article-pager-title">${escapeHtml(newerPost.title)}</span>
          </a>`
              : '<div></div>'
          }
        </nav>`;

    const editUrl = `https://github.com/${BLOG_REPO}/edit/main/content/blog/${post.sourceFile}`;
    const reportUrl = `https://github.com/${BLOG_REPO}/issues/new?template=blog-correction.yml&title=${encodeURIComponent(`Blog correction: ${post.title}`)}`;

    const mainHtml = `  <section class="page-hero">
    <div class="shell">
      <div class="article-shell">
        <nav class="breadcrumbs" aria-label="Breadcrumb">
          <a href="/">Home</a>
          <span aria-hidden="true">/</span>
          <a href="/blog/">Blog</a>
          <span aria-hidden="true">/</span>
          <span aria-current="page">${escapeHtml(post.title)}</span>
        </nav>
        <div class="badge-row" style="margin-bottom: 1rem;">${topicBadges}</div>
        <h1 style="max-width: 28ch;">${escapeHtml(post.title)}</h1>
        <p class="lead">${escapeHtml(post.excerpt)}</p>
        <div class="article-header-meta">
          <time datetime="${post.date}">${escapeHtml(post.dateLabel)}</time>
          <span class="blog-meta-sep" aria-hidden="true">/</span>
          <span>By ${escapeHtml(post.author)}</span>
          <span class="blog-meta-sep" aria-hidden="true">/</span>
          <span>${post.readingMinutes} min read</span>
        </div>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="shell">
      <article class="article-shell">
        ${archiveNotice}
        ${coverHtml}
        ${tocHtml}
        <div class="article-prose">
${post.bodyHtml}
        </div>
        <div class="article-footer-bar">
          <div class="button-row">
            <a class="button button-outline button-sm" href="/blog/">Back to All Articles</a>
            <a class="button button-subtle button-sm" href="${escapeHtml(editUrl)}" target="_blank" rel="noopener noreferrer">
              <img src="/assets/img/icons/github.svg" alt="" width="15" height="15" loading="lazy">
              <span>Suggest an Edit</span>
            </a>
          </div>
          <div class="button-row">
            <a class="text-link" href="${escapeHtml(reportUrl)}" target="_blank" rel="noopener noreferrer">Report a Correction</a>
            ${mediumNote}
            <a class="text-link" href="/blog/feed.xml">Atom Feed</a>
          </div>
        </div>
        ${pagerHtml}
      </article>
    </div>
  </section>`;

    const postDir = join(BLOG_OUT, post.slug);
    mkdirSync(postDir, { recursive: true });
    writeFileSync(
      join(postDir, 'index.html'),
      renderDocument({
        title: seoTitle,
        socialTitle: post.title,
        description: post.metaDescription,
        canonicalUrl: post.canonicalUrl,
        ogType: 'article',
        ogImage: ogImg,
        ogImageWidth: ogW,
        ogImageHeight: ogH,
        articleMeta,
        jsonLd,
        mainHtml,
      }),
      'utf8'
    );
  }

  // 2. Write paginated blog index pages (/blog/index.html and /blog/page/2..N/index.html)
  // Page 1 shows 1 full-width featured card + 10 grid cards (5 balanced 2-column rows) so there is never an orphan gap.
  const remainingAfterFirst = Math.max(0, posts.length - FIRST_PAGE_POSTS);
  const totalPages = 1 + Math.ceil(remainingAfterFirst / POSTS_PER_PAGE);
  for (let page = 1; page <= totalPages; page++) {
    const isFirst = page === 1;
    const startIdx = isFirst ? 0 : FIRST_PAGE_POSTS + (page - 2) * POSTS_PER_PAGE;
    const count = isFirst ? FIRST_PAGE_POSTS : POSTS_PER_PAGE;
    const slice = posts.slice(startIdx, startIdx + count);
    const canonicalUrl = `${SITE_URL}${pageHref(page)}`;
    const prevUrl = page > 1 ? `${SITE_URL}${pageHref(page - 1)}` : '';
    const nextUrl = page < totalPages ? `${SITE_URL}${pageHref(page + 1)}` : '';

    const pageTitle = isFirst
      ? 'Pirate Chain Blog | ARRR Updates, Ironwood & Releases'
      : `Pirate Chain Blog | Page ${page} of ${totalPages} Archive`;
    const pageDesc = isFirst
      ? 'Official Pirate Chain (ARRR) blog featuring monthly protocol updates, Ironwood upgrade news, Stashi wallet releases, and privacy research since 2018.'
      : `Browse page ${page} of ${totalPages} in the official Pirate Chain (ARRR) blog archive covering wallet releases, monthly updates, and privacy milestones.`;

    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
            { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog/` },
            ...(isFirst ? [] : [{ '@type': 'ListItem', position: 3, name: `Page ${page}`, item: canonicalUrl }]),
          ],
        },
        {
          '@type': isFirst ? 'Blog' : 'CollectionPage',
          '@id': `${SITE_URL}/blog/#blog`,
          name: 'Pirate Chain (ARRR) Blog',
          url: canonicalUrl,
          description: pageDesc,
          publisher: { '@id': `${SITE_URL}/#organization` },
        },
        {
          '@type': 'ItemList',
          name: isFirst ? 'Latest Pirate Chain Blog Posts' : `Pirate Chain Blog Posts Page ${page}`,
          itemListElement: slice.map((p, idx) => ({
            '@type': 'ListItem',
            position: startIdx + idx + 1,
            name: p.title,
            url: p.canonicalUrl,
          })),
        },
      ],
    };

    const featuredHtml = isFirst && slice.length > 0 ? renderFeaturedCard(slice[0]) : '';
    const gridSlice = isFirst ? slice.slice(1) : slice;
    const cardsHtml = gridSlice.map((p, idx) => renderCard(p, { headingTag: 'h3', eager: !isFirst && idx < 2 })).join('\n      ');

    const mainHtml = `  <section class="page-hero">
    <div class="shell">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a>
        <span aria-hidden="true">/</span>
        ${isFirst ? '<span aria-current="page">Blog</span>' : `<a href="/blog/">Blog</a><span aria-hidden="true">/</span><span aria-current="page">Page ${page}</span>`}
      </nav>
      <span class="kicker">Official Archive &amp; Updates</span>
      <h1>${isFirst ? 'Pirate Chain Blog' : `Pirate Chain Blog: Page ${page}`}</h1>
      <p class="lead">Monthly engineering updates, Ironwood shielded pool milestones, Stashi and Treasure Chest wallet releases, and privacy research from 2018 through ${years[0]}.</p>
      <div class="page-hero-meta">
        <a class="badge badge-action" href="/blog/contributing/">+ Write a Post</a>
        <span class="badge badge-gold">${posts.length} Published Articles</span>
        <a class="badge" href="/blog/topics/">Browse ${topicList.length} Topics</a>
        <a class="badge" href="/blog/feed.xml">Atom Feed</a>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="shell stack-lg">
      ${renderTopicPills(topicCounts)}
      ${renderSearchControls(topicCounts, years)}
      <div id="blog-search-results" hidden></div>
      <div id="blog-static-archive" class="stack-lg">
        ${featuredHtml}
        <div class="blog-grid">
          ${cardsHtml}
        </div>
        ${renderPagination(page, totalPages)}
      </div>
    </div>
  </section>`;

    const outDir = isFirst ? BLOG_OUT : join(BLOG_OUT, 'page', String(page));
    mkdirSync(outDir, { recursive: true });
    writeFileSync(
      join(outDir, 'index.html'),
      renderDocument({
        title: pageTitle,
        description: pageDesc,
        canonicalUrl,
        prevUrl,
        nextUrl,
        jsonLd,
        mainHtml,
        extraScripts: '  <script defer src="/assets/js/blog.js"></script>\n',
      }),
      'utf8'
    );
  }

  // 3. Write /blog/topics/index.html and /blog/topics/<slug>/index.html
  const topicsDir = join(BLOG_OUT, 'topics');
  mkdirSync(topicsDir, { recursive: true });

  const topicsIndexCards = topicList
    .map(
      (t) => `<article class="card">
        <div class="badge-row">
          <span class="badge badge-gold">${t.count} ${t.count === 1 ? 'Article' : 'Articles'}</span>
          <span class="badge">Latest ${t.latestDate}</span>
        </div>
        <h2><a href="/blog/topics/${t.slug}/">${escapeHtml(t.name)}</a></h2>
        <p>${escapeHtml(TOPIC_DESCRIPTIONS[t.name] || `Pirate Chain blog articles covering ${t.name}.`)}</p>
        <div class="card-actions">
          <a class="text-link" href="/blog/topics/${t.slug}/">Browse ${escapeHtml(t.name)}</a>
        </div>
      </article>`
    )
    .join('\n      ');

  writeFileSync(
    join(topicsDir, 'index.html'),
    renderDocument({
      title: 'Pirate Chain Blog Topics | ARRR Updates & Archives',
      description: 'Browse Pirate Chain (ARRR) blog posts by topic: monthly updates, Stashi and Treasure Chest wallets, Ironwood upgrades, atomic swaps, mining, and security.',
      canonicalUrl: `${SITE_URL}/blog/topics/`,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
              { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog/` },
              { '@type': 'ListItem', position: 3, name: 'Topics', item: `${SITE_URL}/blog/topics/` },
            ],
          },
          {
            '@type': 'CollectionPage',
            name: 'Pirate Chain Blog Topics',
            url: `${SITE_URL}/blog/topics/`,
            description: 'Curated topic hubs for the official Pirate Chain (ARRR) blog archive.',
          },
        ],
      },
      mainHtml: `  <section class="page-hero">
    <div class="shell">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a>
        <span aria-hidden="true">/</span>
        <a href="/blog/">Blog</a>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Topics</span>
      </nav>
      <span class="kicker">Curated Archive</span>
      <h1>Blog Topics</h1>
      <p class="lead">Explore ${posts.length} Pirate Chain articles organized into ${topicList.length} verified categories. Every topic page works with zero JavaScript in Tor Safest mode.</p>
    </div>
  </section>

  <section class="band">
    <div class="shell">
      <div class="grid-2">
        ${topicsIndexCards}
      </div>
    </div>
  </section>`,
    }),
    'utf8'
  );

  for (const topic of topicList) {
    const topicUrl = `${SITE_URL}/blog/topics/${topic.slug}/`;
    const topicTitle = formatSeoTitle(`${topic.name} | Pirate Chain Blog`);
    const topicDesc = `${TOPIC_DESCRIPTIONS[topic.name] || `Official Pirate Chain blog posts about ${topic.name}.`} Browse all ${topic.count} articles in this topic.`.slice(0, 158);
    const topicCards = topic.posts.map((p, idx) => renderCard(p, { headingTag: 'h2', eager: idx < 2 })).join('\n      ');

    const tDir = join(topicsDir, topic.slug);
    mkdirSync(tDir, { recursive: true });
    writeFileSync(
      join(tDir, 'index.html'),
      renderDocument({
        title: topicTitle,
        description: topicDesc,
        canonicalUrl: topicUrl,
        jsonLd: {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
                { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog/` },
                { '@type': 'ListItem', position: 3, name: 'Topics', item: `${SITE_URL}/blog/topics/` },
                { '@type': 'ListItem', position: 4, name: topic.name, item: topicUrl },
              ],
            },
            {
              '@type': 'CollectionPage',
              name: `${topic.name} | Pirate Chain Blog`,
              url: topicUrl,
              description: topicDesc,
            },
            {
              '@type': 'ItemList',
              name: `${topic.name} Articles`,
              itemListElement: topic.posts.map((p, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                name: p.title,
                url: p.canonicalUrl,
              })),
            },
          ],
        },
        mainHtml: `  <section class="page-hero">
    <div class="shell">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a>
        <span aria-hidden="true">/</span>
        <a href="/blog/">Blog</a>
        <span aria-hidden="true">/</span>
        <a href="/blog/topics/">Topics</a>
        <span aria-hidden="true">/</span>
        <span aria-current="page">${escapeHtml(topic.name)}</span>
      </nav>
      <span class="kicker">Blog Topic</span>
      <h1>${escapeHtml(topic.name)}</h1>
      <p class="lead">${escapeHtml(TOPIC_DESCRIPTIONS[topic.name] || `Official Pirate Chain blog articles covering ${topic.name}.`)}</p>
      <div class="page-hero-meta">
        <span class="badge badge-gold">${topic.count} ${topic.count === 1 ? 'Article' : 'Articles'}</span>
        <a class="text-link" href="/blog/">View All Articles</a>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="shell stack-lg">
      ${renderTopicPills(topicCounts, topic.slug)}
      <div class="blog-grid">
        ${topicCards}
      </div>
    </div>
  </section>`,
      }),
      'utf8'
    );
  }

  // 3b. Write /blog/contributing/index.html (How to Write & Publish a New Post)
  const todayIso = new Date().toISOString().slice(0, 10);
  const starterTemplate = `---
{
  "id": "${todayIso}-your-post-slug",
  "slug": "your-post-slug",
  "title": "Your Article Title Here",
  "date": "${todayIso}",
  "author": "Your Name or Handle",
  "topics": [
    "Monthly Updates"
  ],
  "excerpt": "A concise 1 to 2 sentence introduction shown on blog cards and below the title.",
  "metaDescription": "A concise 140 to 158 character summary for search engines.",
  "cover": null,
  "coverAlt": "Short description of the cover image",
  "source": "piratechain",
  "archived": false
}
---
## First Section Heading

Write your article in standard Markdown. Bold (**text**), italics (*text*), inline code (\`pirate-cli\`), lists, blockquotes, and links all work automatically.

## Second Section Heading

- Bullet points render cleanly.
- External links open in a new tab with security headers automatically.
`;
  const githubNewPostUrl = `https://github.com/${BLOG_REPO}/new/main/content/blog?filename=${encodeURIComponent(`${todayIso}-your-post-slug.md`)}&value=${encodeURIComponent(starterTemplate)}`;
  const githubIssueSubmitUrl = `https://github.com/${BLOG_REPO}/issues/new?template=blog-submission.yml`;

  const contributingDir = join(BLOG_OUT, 'contributing');
  mkdirSync(contributingDir, { recursive: true });
  writeFileSync(
    join(contributingDir, 'index.html'),
    renderDocument({
      title: 'Write & Publish a Blog Post | Pirate Chain (ARRR)',
      description: 'Learn how to publish a new Pirate Chain (ARRR) blog post or propose an edit using Markdown on GitHub, an issue draft, or the local CLI helper.',
      canonicalUrl: `${SITE_URL}/blog/contributing/`,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
              { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog/` },
              { '@type': 'ListItem', position: 3, name: 'Write a Post', item: `${SITE_URL}/blog/contributing/` },
            ],
          },
          {
            '@type': 'WebPage',
            name: 'Write and Publish a Pirate Chain Blog Post',
            url: `${SITE_URL}/blog/contributing/`,
            description: 'Zero-tracker GitHub Pull Request and Markdown publishing guide for piratechain.com/blog/.',
          },
        ],
      },
      mainHtml: `  <section class="page-hero">
    <div class="shell">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a>
        <span aria-hidden="true">/</span>
        <a href="/blog/">Blog</a>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Write a Post</span>
      </nav>
      <span class="kicker">Open-Source Publishing</span>
      <h1>Write &amp; Publish a Blog Post</h1>
      <p class="lead">PirateChain.com uses zero third-party CMS platforms, OAuth trackers, or CAPTCHAs. Anyone can propose a new article or edit an existing post directly via GitHub Markdown, with automated CI verification before merge.</p>
      <div class="button-row" style="margin-top: 1.5rem;">
        <a class="button button-gold" href="${escapeHtml(githubNewPostUrl)}" target="_blank" rel="noopener noreferrer">
          <img src="/assets/img/icons/github.svg" alt="" width="16" height="16">
          <span>Create New Post on GitHub</span>
        </a>
        <a class="button button-outline" href="${escapeHtml(githubIssueSubmitUrl)}" target="_blank" rel="noopener noreferrer">Submit Draft (No Code)</a>
        <a class="text-link" href="/blog/">Back to Blog</a>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="shell stack-lg">
      <div class="grid-3">
        <article class="card card-featured">
          <span class="badge badge-gold">Option 1 (Fastest)</span>
          <h3>Publish in Browser via GitHub</h3>
          <p>Click <strong>Create New Post on GitHub</strong> above to open a pre-filled Markdown file in <code>content/blog/</code>. Rename the filename, write your post, and click <strong>Propose new file</strong>. GitHub opens a Pull Request automatically and CI builds &amp; verifies your post.</p>
        </article>

        <article class="card card-featured">
          <span class="badge badge-gold">Option 2 (No Code)</span>
          <h3>Submit a Draft via Issue</h3>
          <p>Prefer not to format JSON frontmatter or Git PRs? Use the <a href="${escapeHtml(githubIssueSubmitUrl)}" target="_blank" rel="noopener noreferrer">Submit Draft via Issue</a> form on GitHub and a maintainer will review, format, and publish your post.</p>
        </article>

        <article class="card card-featured">
          <span class="badge badge-gold">Option 3 (Local CLI)</span>
          <h3>Maintainer Local Workflow</h3>
          <p>Run <code>node scripts/new-post.mjs "Your Post Title"</code> to scaffold a dated Markdown file in <code>content/blog/</code>, edit locally, then run <code>node scripts/build-blog.mjs</code> and <code>node scripts/verify-site.mjs</code>.</p>
        </article>
      </div>

      <div class="grid-asymmetric">
        <article class="card card-featured">
          <h2>Starter Post Template (Markdown)</h2>
          <p>Save new posts in <code>content/blog/YYYY-MM-DD-your-slug.md</code>. Both <code>.md</code> (Markdown) and sanitized <code>.html</code> files are supported automatically.</p>
          <div class="code-copy-box">
            <pre><code>${escapeHtml(starterTemplate.trim())}</code></pre>
            <button type="button" class="copy-icon-btn" data-copy-icon data-copy-text="${escapeHtml(starterTemplate.trim())}" aria-label="Copy blog post template" title="Copy blog post template">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5" y="5" width="8.5" height="8.5" rx="1.5" stroke="currentColor" stroke-width="1.5"/><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2H3.5A1.5 1.5 0 0 0 2 3.5V9.5A1.5 1.5 0 0 0 3.5 11H5" stroke="currentColor" stroke-width="1.5"/></svg>
            </button>
          </div>
        </article>

        <article class="card card-featured">
          <h2>Validation &amp; Guidelines</h2>
          <ul>
            <li><strong>Topics (1 to 3):</strong> <code>Monthly Updates</code>, <code>Wallets</code>, <code>Ironwood &amp; Upgrades</code>, <code>Privacy &amp; Technology</code>, <code>Exchanges &amp; Swaps</code>, <code>Mining</code>, <code>Ecosystem &amp; Merchants</code>, <code>Security</code>, <code>Community &amp; Events</code>, <code>Announcements</code>.</li>
            <li><strong>Cover images:</strong> Optional (<code>"cover": null</code> uses the branded Pirate Chain emblem). For custom covers, save an optimized WebP (&lt;= 1280px wide) at <code>assets/img/blog/&lt;slug&gt;/&lt;slug&gt;-cover.webp</code> and set <code>"cover"</code> in frontmatter. Dimensions are detected automatically.</li>
            <li><strong>Automated PR Checks:</strong> Every Pull Request runs <code>build-blog.mjs</code> and <code>verify-site.mjs</code> to validate frontmatter JSON, canonical topics, single <code>&lt;h1&gt;</code>, valid JSON-LD schema, image dimensions, internal links, and zero trackers/XSS before merge.</li>
          </ul>
        </article>
      </div>
    </div>
  </section>`,
    }),
    'utf8'
  );

  // 4. Write Atom feed, search index, and blog sitemap
  writeFileSync(join(BLOG_OUT, 'feed.xml'), buildAtomFeed(posts), 'utf8');

  const searchIndex = posts.map((p) => ({
    title: p.title,
    url: p.url,
    date: p.date,
    dateLabel: p.dateLabel,
    author: p.author,
    topics: p.topics,
    excerpt: p.excerpt,
    readingMinutes: p.readingMinutes,
    cover: p.coverInfo ? p.coverInfo.url : null,
    coverWidth: p.coverInfo ? p.coverInfo.width : null,
    coverHeight: p.coverInfo ? p.coverInfo.height : null,
  }));
  writeFileSync(join(BLOG_OUT, 'search-index.json'), JSON.stringify(searchIndex), 'utf8');
  writeFileSync(join(ROOT, 'sitemap-blog.xml'), buildBlogSitemap(posts, topicCounts), 'utf8');

  // 5. Update Homepage Latest Updates strip & JSON-LD
  updateHomePage(posts.slice(0, 3));

  console.log(`Built ${posts.length} blog posts, ${totalPages} archive pages, ${topicList.length} topic hubs, feed.xml, search-index.json, and sitemap-blog.xml (media: ${mediaBaseUrl}).`);
}

main();
