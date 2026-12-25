# PirateChain.com

Pure static HTML5, CSS3, and Vanilla ES6+ website for **Pirate Chain (ARRR)**, built for privacy-first delivery (zero runtime npm dependencies, zero third-party CDNs, zero trackers, zero cookies, Tor Safest mode compatible) with a static Markdown/HTML blog generator and automated GitHub wallet release sync.

## Tech Stack
- **Markup:** Semantic static HTML5 across folder-based routes (`/wallets/`, `/technology/`, `/exchanges/`, `/mining/`, `/ironwood/`, `/ecosystem/`, `/blog/`, `/donate/`, `/about/`, `/faq/`, `/contact/`, `/brand/`, `/privacy/`, `/terms/`, `/comparisons/pirate-chain-vs-monero/`, `/comparisons/pirate-chain-vs-zcash/`)
- **Styling:** Modular vanilla CSS (`assets/css/tokens.css`, `base.css`, `layout.css`, `components.css`, `blog.css`) with self-hosted `.woff2` fonts (`Inter`, `IBM Plex Mono`)
- **Client Scripts:** Progressive-enhancement Vanilla ES6+ (`assets/js/main.js`, `wallets.js`, `calculator.js`, `blog.js`)
- **Automation:** Zero-dependency Node.js 22+ scripts (`scripts/build-blog.mjs`, `scripts/new-post.mjs`, `scripts/sync-releases.mjs`, `scripts/stage-site.mjs`, `scripts/verify-site.mjs`) and GitHub Actions (`.github/workflows/`)

## Folder Structure
- `index.html`, `404.html`, `robots.txt`, `llms.txt`, `sitemap.xml`, `sitemap-blog.xml`, `.nojekyll`, `.well-known/security.txt`: Root entry points, security policy, and crawler metadata
- `wallets/`, `technology/`, `exchanges/`, `mining/`, `ironwood/`, `ecosystem/`, `donate/`, `about/`, `faq/`, `contact/`, `brand/`, `privacy/`, `terms/`, `comparisons/`: Canonical static pages
- `content/blog/`: Editable source files (`.md` or sanitized `.html`) for official blog posts
- `blog/`: Generated static blog archive (balanced 2-column paginated pages, `/blog/topics/`, `/blog/contributing/`, `/blog/feed.xml`, `/blog/search-index.json`, and `/blog/<slug>/` articles)
- `crowdfunding/`, `v-arrr/`, `community/`, `whitepaper/`, `roadmap/`, `team/`, `discord/`: Legacy and shortcut URL redirects
- `assets/`: Self-hosted fonts, brand SVGs, Open Graph image, local 2026 blog covers, modular CSS, and vanilla JS
- `data/releases.json`, `data/blog-media-manifest.json`: Synced wallet release metadata and blog media dimension manifest (`media.piratechain.com`)
- `scripts/`: Static blog generator, new-post scaffolder, wallet release sync, GitHub Pages staging, and automated verification suite
- `.github/`: GitHub Actions workflows (`deploy-pages.yml`, `sync-wallet-releases.yml`), PR template, and blog submission/correction issue forms

## Writing & Publishing Blog Posts
No CMS, database, OAuth app, or third-party editor is required. Posts live in `content/blog/` as standard Markdown (`.md`) or sanitized `.html` files with JSON frontmatter.

1. **In Browser via GitHub (Community & Maintainers):**
   - Open `/blog/contributing/` (via the **+ Write a Post** button on `/blog/`) and click **Create New Post on GitHub**.
   - Rename the dated `.md` file, write in standard Markdown, and propose a Pull Request.
   - GitHub Actions automatically runs `node scripts/build-blog.mjs` and `node scripts/verify-site.mjs` on every PR and deploys to GitHub Pages on merge to `main`.
2. **No-Code Draft Submission:**
   - Use the **Submit a New Blog Post Draft** issue form (`.github/ISSUE_TEMPLATE/blog-submission.yml`) or the **Suggest an Edit** / **Report a Correction** links at the bottom of any article.
3. **Local Maintainer CLI Workflow:**
   - Scaffold a new Markdown post:
     ```sh
     node scripts/new-post.mjs "Article Title" --author "KOSIUS" --topics "Monthly Updates,Wallets"
     ```
   - *(Optional)* Add an optimized WebP cover (`<= 1280px` wide) under `assets/img/blog/<slug>/<slug>-cover.webp` and set `"cover": "blog/<slug>/<slug>-cover.webp"` in frontmatter (dimensions are detected automatically).
   - Rebuild and verify:
     ```sh
     node scripts/build-blog.mjs && node scripts/verify-site.mjs
     ```

## Local Setup, Preview & Verification
Requires only Node.js 22+ and Python 3 (for local static HTTP preview). No `npm install` or bundler is needed.

- Preview locally at root URL: `python3 -m http.server 8080` then open `http://127.0.0.1:8080/`
- Rebuild blog pages, Atom feed, search index, homepage strip, and `sitemap-blog.xml`: `node scripts/build-blog.mjs`
- Sync latest upstream wallet releases: `node scripts/sync-releases.mjs`
- Run full quality, SEO, schema, link, and privacy verification suite: `node scripts/verify-site.mjs`
- Stage clean production artifact into `_site/` (gitignored): `node scripts/stage-site.mjs`

## Environment Variables
- `GITHUB_TOKEN` *(optional locally, automatic in GitHub Actions)*: Increases GitHub Releases API rate limit for `scripts/sync-releases.mjs`
- `BLOG_REPO` *(optional, defaults to current repository slug in `scripts/build-blog.mjs`)*: Controls the target repository for **Suggest an Edit**, **Report a Correction**, and **Create New Post on GitHub** links
- `MEDIA_BASE_URL` *(optional, defaults to `https://media.piratechain.com`)*: Base origin for first-party archived blog media and cached YouTube WebP thumbnails
- `PAGES_BASE_PATH` / `PAGES_BASE_URL` *(optional, automatic in GitHub Actions)*: Rewrites root-relative paths and preview OG/Twitter URLs inside `_site/` for GitHub Pages subpath previews when no `CNAME` file is present

## Architecture Notes & Scope
- **First-Party Blog Media (`media.piratechain.com`):** Historical blog archive images and cached YouTube thumbnails are served from a dedicated static GitHub Pages repository (`PirateNetwork/piratechain-media` behind Cloudflare) so this repository remains lightweight while keeping zero third-party CDNs. Covers for 2026 posts stay locally in `assets/img/blog/`.
- **Zero-JS / Tor Safest Mode:** All navigation, wallet matrices, FAQs, static blog pagination (`/blog/page/N/`), static topic hubs (`/blog/topics/<slug>/`), tables of contents, and cached YouTube video links work with JavaScript disabled. Client scripts provide progressive enhancement only.

## Deployment
See [DEPLOYMENT.md](DEPLOYMENT.md) for GitHub Pages configuration, `media.piratechain.com` setup, automated wallet release sync workflows, Cloudflare DNS/CSP headers, and zero-tracker Google Search Console verification.
