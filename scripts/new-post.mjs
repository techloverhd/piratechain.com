#!/usr/bin/env node
/**
 * Scaffold a new Pirate Chain blog post in content/blog/ (scripts/new-post.mjs)
 * Zero external dependencies.
 *
 * Usage:
 *   node scripts/new-post.mjs "My Post Title" --author "KOSIUS" --topics "Monthly Updates,Wallets"
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const CONTENT_DIR = join(ROOT, 'content', 'blog');

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log('Usage: node scripts/new-post.mjs "Article Title" [--author "Name"] [--topics "Monthly Updates,Wallets"] [--date YYYY-MM-DD]');
  process.exit(0);
}

let title = '';
let author = 'Pirate Chain';
let topics = ['Announcements'];
let date = new Date().toISOString().slice(0, 10);

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--author' && args[i + 1]) {
    author = args[++i].trim();
  } else if (args[i] === '--topics' && args[i + 1]) {
    topics = args[++i].split(',').map((t) => t.trim()).filter(Boolean);
  } else if (args[i] === '--date' && args[i + 1]) {
    date = args[++i].trim();
  } else if (!title && !args[i].startsWith('--')) {
    title = args[i].trim();
  }
}

if (!title) {
  console.error('Error: Please provide an article title.');
  process.exit(1);
}
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error('Error: --date must be in YYYY-MM-DD format.');
  process.exit(1);
}

const slug = title
  .toLowerCase()
  .replace(/&/g, 'and')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 80);

const id = `${date}-${slug}`;
const outPath = join(CONTENT_DIR, `${id}.md`);

if (existsSync(outPath)) {
  console.error(`Error: Post already exists at ${outPath}`);
  process.exit(1);
}

mkdirSync(CONTENT_DIR, { recursive: true });

const frontmatter = {
  id,
  slug,
  title,
  date,
  author,
  topics,
  excerpt: 'Write a concise 1 to 2 sentence introduction shown on blog cards and below the title.',
  metaDescription: 'Write a concise 140 to 158 character summary for search engines.',
  cover: null,
  coverAlt: title,
  source: 'piratechain',
  archived: false,
};

const content = `---
${JSON.stringify(frontmatter, null, 2)}
---
## Overview

Start writing your Pirate Chain article here in standard Markdown.

## Key Highlights

- First key takeaway
- Second key takeaway
`;

writeFileSync(outPath, content, 'utf8');
console.log(`Created: content/blog/${id}.md`);
console.log('Next steps:');
console.log('  1. Edit the excerpt, metaDescription, topics, and Markdown body.');
console.log('  2. (Optional) Add a WebP cover at assets/img/blog/' + slug + '/' + slug + '-cover.webp and set "cover" in frontmatter.');
console.log('  3. Run: node scripts/build-blog.mjs && node scripts/verify-site.mjs');
