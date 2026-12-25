# PirateChain.com

Pure static HTML5, CSS3, and Vanilla ES6+ website for **Pirate Chain (ARRR)**, built for privacy-first delivery (zero runtime npm dependencies, zero third-party CDNs, zero trackers, zero cookies, Tor Safest mode compatible) and automated GitHub wallet release synchronization.

## Tech Stack
- **Markup:** Semantic static HTML5 across folder-based routes (`/wallets/`, `/technology/`, `/exchanges/`, `/mining/`, `/ironwood/`, `/ecosystem/`, `/blog/`, `/donate/`, `/comparisons/pirate-chain-vs-monero/`, `/comparisons/pirate-chain-vs-zcash/`)
- **Styling:** Modular vanilla CSS (`assets/css/tokens.css`, `base.css`, `layout.css`, `components.css`, `blog.css`) with self-hosted `.woff2` fonts
- **Client Scripts:** Progressive-enhancement Vanilla ES6+ (`assets/js/main.js`, `wallets.js`, `calculator.js`, `blog.js`)
- **Automation:** Zero-dependency Node.js 22+ scripts (`scripts/build-blog.mjs`, `scripts/sync-releases.mjs`, `scripts/stage-site.mjs`, `scripts/verify-site.mjs`) and GitHub Actions (`.github/workflows/`)

## Folder Structure
- `index.html`, `404.html`, `robots.txt`, `llms.txt`, `sitemap.xml`, `sitemap-blog.xml`, `.nojekyll`: Root entry points and crawler metadata
- `wallets/`, `technology/`, `exchanges/`, `mining/`, `ironwood/`, `ecosystem/`, `blog/`, `donate/`, `comparisons/`: Canonical pages and generated static blog archive
- `content/blog/`: Editable sanitized source files for all 117 official blog posts (113 preserved legacy WordPress URLs + Oct–Dec 2026 updates)
- `crowdfunding/`, `v-arrr/`, `about/`, `faq/`, `community/`, `whitepaper/`, `privacy/`, `roadmap/`: Legacy URL redirects
- `assets/`: Self-hosted fonts, brand SVGs, Open Graph image, local 2026 blog covers, modular CSS, and vanilla JS
- `data/releases.json`, `data/blog-media-manifest.json`: Normalized wallet releases and verified blog media dimensions/manifest (`media.piratechain.com`)
- `scripts/`: Static blog generator, release sync, GitHub Pages staging, and quality-gate verification scripts

## Local Preview & Verification
No package installation is required.

- Preview locally: `python3 -m http.server 8080` then open `http://127.0.0.1:8080/`
- Rebuild static blog archive, Atom feed, and blog sitemap: `node scripts/build-blog.mjs`
- Sync latest upstream wallet releases: `node scripts/sync-releases.mjs`
- Run automated site verification: `node scripts/verify-site.mjs`

## Environment Variables
- `GITHUB_TOKEN` (optional locally, automatic in GitHub Actions): Increases GitHub Releases API rate limit for `scripts/sync-releases.mjs`
- `PAGES_BASE_PATH` (optional, automatic in GitHub Actions): Rewrites root-relative paths inside `_site/` for project subpath previews when no `CNAME` file is present

## Deployment
See [DEPLOYMENT.md](DEPLOYMENT.md) for GitHub Pages configuration, automated release sync workflows, and custom domain DNS setup.
