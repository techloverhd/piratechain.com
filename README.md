# PirateChain.com

Pure static HTML5, CSS3, and Vanilla ES6+ website for **Pirate Chain (ARRR)**, built for privacy-first delivery (zero runtime npm dependencies, zero third-party CDNs, zero trackers, zero cookies, Tor Safest mode compatible) and automated GitHub wallet release synchronization.

## Tech Stack
- **Markup:** Semantic static HTML5 across folder-based routes (`/wallets/`, `/technology/`, `/exchanges/`, `/mining/`, `/ironwood/`, `/ecosystem/`, `/donate/`, `/comparisons/pirate-chain-vs-monero/`, `/comparisons/pirate-chain-vs-zcash/`)
- **Styling:** Modular vanilla CSS (`assets/css/tokens.css`, `base.css`, `layout.css`, `components.css`) with self-hosted `.woff2` fonts
- **Client Scripts:** Progressive-enhancement Vanilla ES6+ (`assets/js/main.js`, `wallets.js`, `calculator.js`)
- **Automation:** Zero-dependency Node.js 20+ scripts (`scripts/sync-releases.mjs`, `scripts/stage-site.mjs`, `scripts/verify-site.mjs`) and GitHub Actions (`.github/workflows/`)

## Folder Structure
- `index.html`, `404.html`, `robots.txt`, `llms.txt`, `sitemap.xml`, `.nojekyll`: Root entry points and crawler metadata
- `wallets/`, `technology/`, `exchanges/`, `mining/`, `ironwood/`, `ecosystem/`, `donate/`, `comparisons/`: Canonical pages
- `crowdfunding/`, `v-arrr/`, `about/`, `faq/`, `community/`, `whitepaper/`, `privacy/`, `roadmap/`: Legacy URL redirects
- `assets/`: Self-hosted fonts, brand SVGs, Open Graph image, modular CSS, and vanilla JS
- `data/releases.json`: Normalized latest wallet releases synced from `PirateNetwork/pirate`, `PirateNetwork/Stashi-Wallet`, and `PirateNetwork/pirate-wallet-lite-recovery`
- `scripts/`: Release sync, GitHub Pages staging, and quality-gate verification scripts

## Local Preview & Verification
No build step or package installation is required.

- Preview locally: `python3 -m http.server 8080` then open `http://127.0.0.1:8080/`
- Sync latest upstream wallet releases: `node scripts/sync-releases.mjs`
- Run automated site verification: `node scripts/verify-site.mjs`

## Environment Variables
- `GITHUB_TOKEN` (optional locally, automatic in GitHub Actions): Increases GitHub Releases API rate limit for `scripts/sync-releases.mjs`
- `PAGES_BASE_PATH` (optional, automatic in GitHub Actions): Rewrites root-relative paths inside `_site/` for project subpath previews when no `CNAME` file is present

## Deployment
See [DEPLOYMENT.md](DEPLOYMENT.md) for GitHub Pages configuration, automated release sync workflows, and custom domain DNS setup.
