# PirateChain.com GitHub Pages Deployment & DNS Cutover Guide

This repository contains a pure static HTML5, CSS3, and Vanilla ES6+ website with zero runtime npm packages and zero third-party CDNs.

## 1. Repository & GitHub Pages Configuration

1. Upload this repository to your target GitHub repository (for example, `PirateNetwork/piratechain.com` or a staging repo under your account) on the `main` branch.
2. Open **Settings -> Pages** in the GitHub repository.
3. Under **Build and deployment -> Source**, select **GitHub Actions**.
4. Open the **Actions** tab and verify that **Deploy to GitHub Pages** succeeds.
   - The workflow automatically runs `node scripts/verify-site.mjs` (editorial checks, keyword coverage, internal links, asset checks, JSON-LD validation, and zero-external-tracker checks) before deploying.
   - Non-public repository files (`DEPLOYMENT.md`, `README.md`, `scripts/`, `.github/`) are excluded from the staged `_site/` Pages artifact.
5. Preview the live site at `https://<org-or-user>.github.io/<repo>/` (or `https://<org>.github.io/` if hosted on an org root repo) before switching production DNS.
   - Note: If previewing in a subpath (`/<repo>/`), absolute root links (`/wallets/`, `/assets/...`) assume root domain hosting (`https://piratechain.com/`). Test locally at root via `python3 -m http.server 8080` or on an org/custom preview domain.

## 2. Automated Wallet Release Sync

The workflow `.github/workflows/sync-wallet-releases.yml` automatically updates wallet download links, versions, SHA-256 checksums, `SoftwareApplication` JSON-LD, and `sitemap.xml` timestamps whenever a new release publishes in:
- `PirateNetwork/pirate` (Treasure Chest GUI & Pirate CLI)
- `PirateNetwork/Stashi-Wallet` (Stashi Wallet)
- `PirateNetwork/pirate-wallet-lite-recovery` (Offline Seed Recovery)

It runs in three ways:
1. **Scheduled Cron:** Every 30 minutes (`*/30 * * * *`) with zero upstream repo changes required.
2. **Manual Dispatch:** Click **Run workflow** under **Actions -> Sync Wallet Releases**.
3. **Instant Webhook (`repository_dispatch`):** Optional 15-line snippet below for upstream release workflows to update `piratechain.com` within seconds of publishing a new release.

### Optional Upstream Release Trigger Snippet
Add this job to the release workflow in `PirateNetwork/pirate` and `PirateNetwork/Stashi-Wallet` (store a fine-grained PAT with `contents: write` on the website repo as `WEBSITE_DISPATCH_TOKEN`):

```yaml
notify-website:
  runs-on: ubuntu-latest
  if: github.event_name == 'release' && github.event.action == 'published'
  steps:
    - name: Trigger piratechain.com wallet sync
      run: |
        curl -fsSL -X POST \
          -H "Accept: application/vnd.github+json" \
          -H "Authorization: Bearer ${{ secrets.WEBSITE_DISPATCH_TOKEN }}" \
          https://api.github.com/repos/PirateNetwork/piratechain.com/dispatches \
          -d '{"event_type":"wallet-release"}'
```

## 3. Enabling Custom Domain (`piratechain.com`) & Zero-Downtime Cloudflare DNS Cutover

Follow these exact steps when moving production traffic to GitHub Pages:

### Step A: Add the `CNAME` File
Create a single-line file named `CNAME` in the repository root containing only:
```text
piratechain.com
```
Also enter `piratechain.com` under **Settings -> Pages -> Custom domain** in GitHub.

### Step B: Configure Cloudflare DNS Records
In Cloudflare DNS for `piratechain.com`, configure the official GitHub Pages IPv4 (`A`) and IPv6 (`AAAA`) apex records plus the `www` CNAME:

| Type | Name | Target / Value | Proxy Status (Initial Cert) |
| :--- | :--- | :--- | :--- |
| `A` | `@` | `185.199.108.153` | DNS only (grey cloud) while GitHub issues TLS |
| `A` | `@` | `185.199.109.153` | DNS only |
| `A` | `@` | `185.199.110.153` | DNS only |
| `A` | `@` | `185.199.111.153` | DNS only |
| `AAAA` | `@` | `2606:50c0:8000::153` | DNS only |
| `AAAA` | `@` | `2606:50c0:8001::153` | DNS only |
| `AAAA` | `@` | `2606:50c0:8002::153` | DNS only |
| `AAAA` | `@` | `2606:50c0:8003::153` | DNS only |
| `CNAME` | `www` | `<your-org>.github.io` | DNS only (or Proxied after TLS active) |

### Step C: Enforce HTTPS & Security Headers
1. Wait until GitHub Pages shows **DNS check successful** and provisions the Let's Encrypt TLS certificate, then enable **Enforce HTTPS**.
2. Once HTTPS is active on GitHub Pages, you may optionally re-enable Cloudflare Proxy (orange cloud) with **SSL/TLS encryption mode set to Full (strict)** so Cloudflare never downgrades TLS or breaks origin certificates.
3. Recommended Cloudflare Transform / Response Headers for privacy and security:
   - `Content-Security-Policy: default-src 'self'; img-src 'self' https://media.piratechain.com data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self';`
   - `Referrer-Policy: no-referrer`
   - `X-Content-Type-Options: nosniff`
   - `Permissions-Policy: interest-cohort=(), geolocation=(), microphone=(), camera=()`
4. Confirm legacy routes (`/crowdfunding/`, `/v-arrr/`, `/about/`, `/faq/`, `/community/`, `/whitepaper/`, `/privacy/`, `/roadmap/`) and all 113 legacy `/blog/<slug>/` posts resolve cleanly without 404 errors.

## 4. Dedicated Blog Media Subdomain (`media.piratechain.com`) Setup

Historical blog archive images (`blog/<post-id>/*.webp`) and build-time cached YouTube thumbnails (`youtube/yt-<id>.jpg`) are hosted on a separate first-party GitHub Pages repository so the main `piratechain.com` repository stays lean while maintaining zero third-party CDNs. (Covers for 2026 posts stay locally in `assets/img/blog/` so the homepage and `/blog/` page 1 load directly from `piratechain.com`.)

1. **Create GitHub Repository:** Create a public repository named `PirateNetwork/piratechain-media`.
2. **Upload Media Bundle:** Push the contents of the generated local `_media-repo/` directory (`CNAME`, `.nojekyll`, `robots.txt`, `index.html`, `404.html`, `blog/`, `youtube/`, `archive/`) to the `main` branch of `PirateNetwork/piratechain-media`.
   - Before retiring the old WordPress server, also copy `pirate-report.pdf` and `Wallet_Promo-1_Final.mp4` into `archive/` inside `PirateNetwork/piratechain-media`.
3. **Enable GitHub Pages:** In `PirateNetwork/piratechain-media`, open **Settings -> Pages -> Build and deployment -> Source: Deploy from a branch**, select `main` and `/ (root)`.
4. **Configure Cloudflare DNS:** Add a `CNAME` record in Cloudflare for `piratechain.com`:
   - **Type:** `CNAME` | **Name:** `media` | **Target:** `piratenetwork.github.io` | **Proxy status:** DNS only (grey cloud) while GitHub provisions the TLS certificate.
5. **Enforce HTTPS & Edge Caching:** Once GitHub Pages reports DNS check successful and issues TLS, enable **Enforce HTTPS**. You can then optionally turn on Cloudflare Proxy (orange cloud) with **SSL/TLS mode = Full (strict)** and add a Cloudflare Cache Rule for `http.host eq "media.piratechain.com"` with `Cache-Control: public, max-age=31536000, immutable`.

## 5. Zero-Tracker Search Indexing (Google Search Console & Bing Webmaster Tools)

Google Search Console and Bing Webmaster Tools do **not** add any scripts, cookies, or tracking pixels to visitors. Use DNS verification in Cloudflare so zero verification tags touch your HTML:

1. In [Google Search Console](https://search.google.com/search-console), choose **Add property -> Domain** and enter `piratechain.com` (this covers apex, `www`, HTTPS, and `media.piratechain.com`).
2. Copy the `google-site-verification=...` TXT record and add it in Cloudflare DNS (`Type: TXT`, `Name: @`, `Content: google-site-verification=...`).
3. Click **Verify** in Google Search Console, then submit both sitemaps under **Sitemaps**:
   - `https://piratechain.com/sitemap.xml`
   - `https://piratechain.com/sitemap-blog.xml`
4. Optionally repeat with **Bing Webmaster Tools** (which can import directly from Google Search Console or verify via DNS TXT) to monitor Bing, DuckDuckGo, and Yahoo indexing.

## 6. Local Development & Verification Commands

- Rebuild static blog archive & feeds: `node scripts/build-blog.mjs`
- Sync latest releases locally: `node scripts/sync-releases.mjs`
- Run full verification suite: `node scripts/verify-site.mjs`
- Stage `_site/` artifact: `node scripts/stage-site.mjs`
- Preview locally at root URL: `python3 -m http.server 8080` and open `http://127.0.0.1:8080/`
