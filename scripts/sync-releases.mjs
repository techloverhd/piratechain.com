#!/usr/bin/env node
/**
 * Automated GitHub Wallet Release Sync (scripts/sync-releases.mjs)
 * Zero external dependencies (Node 20+ native fetch).
 *
 * Fetches latest non-draft, non-prerelease binaries from:
 *  - PirateNetwork/pirate (Treasure Chest GUI & Pirate CLI)
 *  - PirateNetwork/Stashi-Wallet (Stashi Wallet)
 *  - PirateNetwork/pirate-wallet-lite-recovery (Offline Seed Recovery)
 *
 * Outputs data/releases.json, injects pre-rendered static HTML download
 * matrices into index.html and wallets/index.html, updates SoftwareApplication
 * JSON-LD versions/dates, and updates sitemap.xml <lastmod> timestamps.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DATA_PATH = join(ROOT, 'data', 'releases.json');
const INCLUDE_PRERELEASE = process.argv.includes('--include-prerelease');
const FROM_CACHE = process.argv.includes('--from-cache');

const REPOS = {
  pirate: 'PirateNetwork/pirate',
  stashi: 'PirateNetwork/Stashi-Wallet',
  recovery: 'PirateNetwork/pirate-wallet-lite-recovery',
};

const HEADERS = {
  'User-Agent': 'piratechain-website-release-sync/1.0',
  Accept: 'application/vnd.github+json',
  ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
};

async function fetchJson(url) {
  try {
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.json();
  } catch (err) {
    // Fallback to curl only when a local macOS TLS proxy lacks Node CA trust
    const code = err?.cause?.code || err?.code || '';
    if (code === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' || code === 'SELF_SIGNED_CERT_IN_CHAIN') {
      const args = ['-fsSL', '--max-time', '25', '-H', `User-Agent: ${HEADERS['User-Agent']}`, '-H', `Accept: ${HEADERS.Accept}`];
      if (process.env.GITHUB_TOKEN) args.push('-H', `Authorization: Bearer ${process.env.GITHUB_TOKEN}`);
      args.push(url);
      const out = execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 25 * 1024 * 1024 });
      return JSON.parse(out);
    }
    throw err;
  }
}

async function fetchText(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': HEADERS['User-Agent'] } });
    if (!res.ok) return '';
    return await res.text();
  } catch (err) {
    const code = err?.cause?.code || err?.code || '';
    if (code === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' || code === 'SELF_SIGNED_CERT_IN_CHAIN') {
      try {
        return execFileSync('curl', ['-fsSL', '--max-time', '20', '-H', `User-Agent: ${HEADERS['User-Agent']}`, url], { encoding: 'utf8' });
      } catch (_e) {
        return '';
      }
    }
    return '';
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function cleanSha(digest) {
  if (!digest) return '';
  return String(digest).replace(/^sha256:/i, '').trim().toLowerCase();
}

function parseChecksumMap(text) {
  const map = new Map();
  if (!text) return map;
  for (const line of text.split(/\r?\n/)) {
    // Format 1: "<64-hex>  <filename>"
    const m1 = line.match(/\b([a-fA-F0-9]{64})\s+\*?([^\s`'"|]+)/);
    if (m1) {
      map.set(m1[2].replace(/^.*\//, ''), m1[1].toLowerCase());
      continue;
    }
    // Format 2: "<filename>: <64-hex>" or markdown table
    const m2 = line.match(/([A-Za-z0-9._-]+\.(?:zip|dmg|deb|exe|AppImage|flatpak|apk|aab|ipa|tar\.gz))[^\n]*?([a-fA-F0-9]{64})/i);
    if (m2) {
      map.set(m2[1], m2[2].toLowerCase());
    }
  }
  return map;
}

function pickLatestRelease(releases) {
  const valid = releases.filter((r) => !r.draft && (INCLUDE_PRERELEASE || !r.prerelease));
  if (valid.length === 0) throw new Error('No published release found');
  return valid[0];
}

function resolveSha(asset, checksumMap) {
  const fromDigest = cleanSha(asset.digest);
  if (fromDigest && /^[a-f0-9]{64}$/.test(fromDigest)) return fromDigest;
  return checksumMap.get(asset.name) || '';
}

function makeAssetRecord(asset, os, arch, label, format, checksumMap, allAssets) {
  const sig = allAssets.find((a) => a.name === `${asset.name}.sig` || a.name === `${asset.name}.asc`);
  return {
    name: asset.name,
    os,
    arch,
    label,
    format,
    sizeBytes: asset.size,
    sizeLabel: formatBytes(asset.size),
    downloadUrl: asset.browser_download_url,
    sha256: resolveSha(asset, checksumMap),
    signatureUrl: sig ? sig.browser_download_url : null,
  };
}

function classifyPirateAsset(name, prefix) {
  if (!name.startsWith(prefix)) return null;
  if (name.endsWith('.sig') || name.endsWith('.asc')) return null;

  if (/windows/i.test(name)) {
    return { os: 'windows', arch: 'x86_64', label: 'Windows (64-bit)', format: 'ZIP' };
  }
  if (/arm-macos|arm64-macos/i.test(name)) {
    return {
      os: 'macos',
      arch: 'Apple Silicon (ARM64)',
      label: 'macOS Apple Silicon',
      format: name.endsWith('.dmg') ? 'DMG' : 'ZIP',
    };
  }
  if (/x86_64-macos|intel-macos/i.test(name)) {
    return {
      os: 'macos',
      arch: 'Intel (x86_64)',
      label: 'macOS Intel',
      format: name.endsWith('.dmg') ? 'DMG' : 'ZIP',
    };
  }
  if (/x86_64-linux/i.test(name)) {
    const isDeb = name.endsWith('.deb');
    return {
      os: 'linux-x64',
      arch: 'x86_64',
      label: isDeb ? 'Linux x86_64 (Debian/Ubuntu)' : 'Linux x86_64 (Portable)',
      format: isDeb ? 'DEB' : 'ZIP',
    };
  }
  if (/aarch64-linux|arm64-linux/i.test(name)) {
    const isDeb = name.endsWith('.deb');
    return {
      os: 'linux-arm64',
      arch: 'ARM64 (aarch64)',
      label: isDeb ? 'Linux ARM64 (Debian/Ubuntu)' : 'Linux ARM64 (Portable)',
      format: isDeb ? 'DEB' : 'ZIP',
    };
  }
  return null;
}

function classifyStashiAsset(name) {
  if (name.endsWith('.sig') || name.endsWith('.asc')) return null;
  if (/test-builds|sdk-artifacts|cli-artifacts|ffi-artifacts|qortal-jni|react-native|xcframework|component-|metadata/i.test(name)) {
    return null;
  }
  if (/windows-installer\.exe$/i.test(name) || (/windows/i.test(name) && /\.(exe|zip|msi)$/i.test(name))) {
    return { os: 'windows', arch: 'x86_64', label: 'Windows Installer', format: name.split('.').pop().toUpperCase() };
  }
  if (/macos.*\.dmg$/i.test(name) || /\.dmg$/i.test(name)) {
    return { os: 'macos', arch: 'Universal / Apple Silicon & Intel', label: 'macOS Disk Image', format: 'DMG' };
  }
  if (/\.AppImage$/i.test(name)) {
    const isArm = /arm64|aarch64/i.test(name);
    return {
      os: isArm ? 'linux-arm64' : 'linux-x64',
      arch: isArm ? 'ARM64' : 'x86_64',
      label: isArm ? 'Linux AppImage (arm64)' : 'Linux AppImage',
      format: 'AppImage',
    };
  }
  if (/amd64\.deb$/i.test(name)) {
    return { os: 'linux-x64', arch: 'x86_64 (amd64)', label: 'Linux Debian/Ubuntu (amd64)', format: 'DEB' };
  }
  if (/arm64\.deb$/i.test(name)) {
    return { os: 'linux-arm64', arch: 'ARM64', label: 'Linux Debian/Ubuntu (arm64)', format: 'DEB' };
  }
  if (/\.flatpak$/i.test(name)) {
    const isArm = /arm64|aarch64/i.test(name);
    return {
      os: isArm ? 'linux-arm64' : 'linux-x64',
      arch: isArm ? 'ARM64' : 'x86_64',
      label: isArm ? 'Linux Flatpak (arm64)' : 'Linux Flatpak',
      format: 'Flatpak',
    };
  }
  if (/android.*\.apk$/i.test(name) || /\.apk$/i.test(name)) {
    return { os: 'android', arch: 'ARM64-v8a', label: 'Android APK Direct Install', format: 'APK' };
  }
  if (/\.aab$/i.test(name)) {
    return { os: 'android', arch: 'Universal', label: 'Android App Bundle', format: 'AAB' };
  }
  if (/\.ipa$/i.test(name)) {
    return { os: 'ios', arch: 'ARM64', label: 'iOS Package', format: 'IPA' };
  }
  return null;
}

function classifyRecoveryAsset(name) {
  if (name.endsWith('.sig') || name.endsWith('.asc')) return null;
  if (/windows/i.test(name) && /\.zip$/i.test(name)) {
    return { os: 'windows', arch: 'x64', label: 'Windows (64-bit)', format: 'ZIP' };
  }
  if (/macos-arm64/i.test(name)) {
    return { os: 'macos', arch: 'Apple Silicon (ARM64)', label: 'macOS Apple Silicon', format: 'TAR.GZ' };
  }
  if (/macos-x64/i.test(name)) {
    return { os: 'macos', arch: 'Intel (x64)', label: 'macOS Intel', format: 'TAR.GZ' };
  }
  if (/linux-x64/i.test(name)) {
    return { os: 'linux-x64', arch: 'x64', label: 'Linux x64', format: 'TAR.GZ' };
  }
  if (/linux-arm64/i.test(name)) {
    return { os: 'linux-arm64', arch: 'ARM64', label: 'Linux ARM64', format: 'TAR.GZ' };
  }
  return null;
}

const OS_ORDER = { windows: 1, macos: 2, 'linux-x64': 3, 'linux-arm64': 4, android: 5, ios: 6 };

function sortAssets(list) {
  return list.sort((a, b) => (OS_ORDER[a.os] || 9) - (OS_ORDER[b.os] || 9) || a.label.localeCompare(b.label));
}

function verifyCmdFor(asset) {
  if (asset.os === 'windows') {
    return `Get-FileHash .\\${asset.name} -Algorithm SHA256  # Expected: ${asset.sha256}`;
  }
  if (asset.os === 'macos') {
    return `shasum -a 256 "${asset.name}"  # Expected: ${asset.sha256}`;
  }
  return `echo "${asset.sha256}  ${asset.name}" | sha256sum -c -`;
}

function renderAssetMatrix(release, walletId, extraNote = '') {
  const osPresent = [...new Set(release.assets.map((a) => a.os))];
  const osLabels = {
    windows: 'Windows',
    macos: 'macOS',
    'linux-x64': 'Linux x64',
    'linux-arm64': 'Linux arm64',
    android: 'Android',
    ios: 'iOS',
  };
  const osIcons = {
    windows: '/assets/img/os/windows.svg',
    macos: '/assets/img/os/apple.svg',
    'linux-x64': '/assets/img/os/linux.svg',
    'linux-arm64': '/assets/img/os/linux.svg',
    android: '/assets/img/os/android.svg',
    ios: '/assets/img/os/ios.svg',
  };

  const tabsHtml = osPresent
    .map(
      (os) =>
        `<button type="button" class="os-tab" data-os-tab="${os}" aria-selected="false">` +
        `<img src="${osIcons[os]}" alt="" width="15" height="15" loading="lazy">` +
        `${osLabels[os]}</button>`
    )
    .join('\n        ');

  const rowsHtml = release.assets
    .map((asset) => {
      const shaDisplay = asset.sha256 || 'Verify against release checksum manifest';
      const verifyCmd = asset.sha256 ? verifyCmdFor(asset) : '';
      const sigLink = asset.signatureUrl
        ? `<a class="copy-mini" href="${escapeHtml(asset.signatureUrl)}" target="_blank" rel="noopener noreferrer">GPG Sig</a>`
        : '';

      return `      <div class="release-asset" data-os-item="${asset.os}">
        <div class="release-asset-head">
          <div>
            <strong>${escapeHtml(asset.label)}</strong>
            <div class="release-asset-meta">
              <span>${escapeHtml(asset.arch)}</span>
              <span>${escapeHtml(asset.format)}</span>
              <span>${escapeHtml(asset.sizeLabel)}</span>
            </div>
          </div>
          <div class="button-row">
            ${sigLink}
            <a class="button button-gold button-sm" href="${escapeHtml(asset.downloadUrl)}" target="_blank" rel="noopener noreferrer">Download ${escapeHtml(asset.format)}</a>
          </div>
        </div>
        <div class="checksum-box">
          <span class="checksum-value"><strong>SHA-256:</strong> ${escapeHtml(shaDisplay)}</span>
          ${
            asset.sha256
              ? `<button type="button" class="copy-mini" data-copy-text="${escapeHtml(asset.sha256)}">Copy SHA-256</button>
          <button type="button" class="copy-mini" data-verify-cmd data-verify-os="${asset.os}" data-verify-file="${escapeHtml(asset.name)}" data-verify-sha="${escapeHtml(asset.sha256)}" data-copy-text="${escapeHtml(verifyCmd)}">Copy Verify Cmd</button>`
              : ''
          }
        </div>
      </div>`;
    })
    .join('\n');

  const verifyLinks = [
    `<a class="text-link" href="${escapeHtml(release.releaseUrl)}" target="_blank" rel="noopener noreferrer">Release Notes (${escapeHtml(release.tag)})</a>`,
    release.checksumFileUrl
      ? `<a class="text-link" href="${escapeHtml(release.checksumFileUrl)}" target="_blank" rel="noopener noreferrer">SHA-256 Manifest</a>`
      : '',
    release.publicKeyUrl
      ? `<a class="text-link" href="${escapeHtml(release.publicKeyUrl)}" target="_blank" rel="noopener noreferrer">GPG public_key.asc</a>`
      : '',
    release.signaturesBundleUrl
      ? `<a class="text-link" href="${escapeHtml(release.signaturesBundleUrl)}" target="_blank" rel="noopener noreferrer">Signatures Bundle</a>`
      : '',
  ]
    .filter(Boolean)
    .join('\n      ');

  return `<div class="release-block" data-wallet-matrix="${walletId}">
      <div class="badge-row" style="margin-bottom: 1rem;">
        <span class="badge badge-gold">Version ${escapeHtml(release.tag)}</span>
        <span class="badge">Published ${escapeHtml(release.publishedDate)}</span>
        <span class="badge badge-ok">Verified GitHub Release</span>
      </div>
      <div class="os-tabs" role="tablist" aria-label="${escapeHtml(release.product)} operating systems">
        ${tabsHtml}
      </div>
      <p class="release-empty-prompt" data-os-prompt hidden>Select an operating system above to view verified downloads and SHA-256 checksums.</p>
      <div class="release-asset-list">
${rowsHtml}
      </div>
      ${extraNote ? `<p class="meta-updated" style="margin-top: 0.95rem;">${extraNote}</p>` : ''}
      <div class="card-actions" style="margin-top: 1rem;">
      ${verifyLinks}
      </div>
    </div>`;
}

function renderHomeWalletStrip(data) {
  return `<div class="grid-3">
      <article class="card card-featured">
        <img class="card-icon" src="/assets/img/stashi/stashi-gold-mark.svg" alt="Stashi Wallet emblem" width="44" height="44" loading="lazy">
        <div class="badge-row">
          <span class="badge badge-gold">Recommended</span>
          <span class="badge">${escapeHtml(data.stashi.tag)}</span>
        </div>
        <h3>Stashi Wallet</h3>
        <p>Modern non-custodial privacy wallet powered by Supernova Sync with native Ironwood shielded pool support and built-in Tor wallet routing across Windows, macOS, Linux, and Android APK.</p>
        <div class="card-actions">
          <a class="button button-gold button-sm" href="/wallets/#stashi">Download Stashi</a>
          <a class="text-link" href="https://play.google.com/store/apps/details?id=com.pirate.wallet" target="_blank" rel="noopener noreferrer">Google Play</a>
        </div>
      </article>
      <article class="card">
        <img class="card-icon" src="/assets/img/wallets/treasure-chest-gold.svg" alt="Treasure Chest full node wallet emblem" width="44" height="44" loading="lazy">
        <div class="badge-row">
          <span class="badge">Full Node</span>
          <span class="badge">${escapeHtml(data.treasureChest.tag)}</span>
        </div>
        <h3>Treasure Chest</h3>
        <p>Sovereign Treasure Chest full node wallet validating the complete Pirate Chain blockchain locally with zero reliance on third-party lightwallet servers.</p>
        <div class="card-actions">
          <a class="button button-outline button-sm" href="/wallets/#treasure-chest">Download Full Node</a>
          <a class="text-link" href="/wallets/#sync-guide">Sync guide</a>
        </div>
      </article>
      <article class="card">
        <img class="card-icon" src="/assets/img/wallets/cli-gold.svg" alt="Pirate Chain CLI and Paper Wallet emblem" width="44" height="44" loading="lazy">
        <div class="badge-row">
          <span class="badge">CLI &amp; Cold Storage</span>
          <span class="badge">${escapeHtml(data.pirateCli.tag)}</span>
        </div>
        <h3>CLI, Paper &amp; Mobile</h3>
        <p>Run a headless Pirate Chain CLI node, generate offline keys with Pirate Chain paper wallet, use Edge Wallet ARRR on iOS, or restore legacy seeds via Pirate Wallet Lite Recovery.</p>
        <div class="card-actions">
          <a class="button button-outline button-sm" href="/wallets/#cli">All Wallets &amp; Checksums</a>
        </div>
      </article>
    </div>`;
}

function replaceMarkedRegion(html, markerName, replacement) {
  const start = `<!-- AUTO-RELEASE:${markerName}:START -->`;
  const end = `<!-- AUTO-RELEASE:${markerName}:END -->`;
  const sIdx = html.indexOf(start);
  const eIdx = html.indexOf(end);
  if (sIdx === -1 || eIdx === -1 || eIdx < sIdx) return html;
  return `${html.slice(0, sIdx + start.length)}\n${replacement}\n    ${html.slice(eIdx)}`;
}

function updateJsonLdVersions(html, data) {
  // Replace SoftwareApplication softwareVersion & dateModified for Stashi and Treasure Chest cleanly
  return html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (full, rawJson) => {
    try {
      const parsed = JSON.parse(rawJson);
      const items = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
      let touched = false;
      for (const item of items) {
        if (item['@type'] !== 'SoftwareApplication') continue;
        if (/Stashi/i.test(item.name || '')) {
          item.softwareVersion = data.stashi.tag;
          item.dateModified = data.stashi.publishedDate;
          item.downloadUrl = data.stashi.releaseUrl;
          touched = true;
        } else if (/Treasure Chest/i.test(item.name || '')) {
          item.softwareVersion = data.treasureChest.tag;
          item.dateModified = data.treasureChest.publishedDate;
          item.downloadUrl = data.treasureChest.releaseUrl;
          touched = true;
        }
      }
      if (!touched) return full;
      return `<script type="application/ld+json">\n${JSON.stringify(parsed, null, 2)}\n  </script>`;
    } catch (_err) {
      return full;
    }
  });
}

function updateSitemapDates(todayIso) {
  const sitemapPath = join(ROOT, 'sitemap.xml');
  if (!existsSync(sitemapPath)) return;
  let xml = readFileSync(sitemapPath, 'utf8');
  const targets = ['https://piratechain.com/', 'https://piratechain.com/wallets/'];
  for (const loc of targets) {
    const escaped = loc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(<loc>${escaped}</loc>\\s*<lastmod>)[^<]+(</lastmod>)`, 'g');
    xml = xml.replace(re, `$1${todayIso}$2`);
  }
  writeFileSync(sitemapPath, xml, 'utf8');
}

async function buildReleaseData() {
  const [pirateRels, stashiRels, recoveryRels] = await Promise.all([
    fetchJson(`https://api.github.com/repos/${REPOS.pirate}/releases?per_page=10`),
    fetchJson(`https://api.github.com/repos/${REPOS.stashi}/releases?per_page=10`),
    fetchJson(`https://api.github.com/repos/${REPOS.recovery}/releases?per_page=10`),
  ]);

  const pirateLatest = pickLatestRelease(pirateRels);
  const stashiLatest = pickLatestRelease(stashiRels);
  const recoveryLatest = pickLatestRelease(recoveryRels);

  // Build checksum maps from bodies + manifest files when needed
  const pirateMap = parseChecksumMap(pirateLatest.body || '');

  const stashiShaAsset = stashiLatest.assets.find((a) => /^sha256sum.*\.txt$/i.test(a.name));
  const stashiShaText = stashiShaAsset ? await fetchText(stashiShaAsset.browser_download_url) : '';
  const stashiMap = parseChecksumMap(`${stashiLatest.body || ''}\n${stashiShaText}`);

  const recShaAsset = recoveryLatest.assets.find((a) => /^SHA256SUMS$/i.test(a.name));
  const recShaText = recShaAsset ? await fetchText(recShaAsset.browser_download_url) : '';
  const recMap = parseChecksumMap(`${recoveryLatest.body || ''}\n${recShaText}`);

  // Normalize Treasure Chest GUI
  const qtAssets = [];
  const cliAssets = [];
  for (const a of pirateLatest.assets) {
    const qt = classifyPirateAsset(a.name, 'pirate-qt-');
    if (qt) qtAssets.push(makeAssetRecord(a, qt.os, qt.arch, qt.label, qt.format, pirateMap, pirateLatest.assets));
    const cli = classifyPirateAsset(a.name, 'pirate-cli-');
    if (cli) cliAssets.push(makeAssetRecord(a, cli.os, cli.arch, cli.label, cli.format, pirateMap, pirateLatest.assets));
  }

  const pirateSigs = pirateLatest.assets.find((a) => /^signatures-.*\.zip$/i.test(a.name));
  const piratePubKey = pirateLatest.assets.find((a) => /public_key\.asc/i.test(a.name));
  const stashiPubKey = stashiLatest.assets.find((a) => /public_key\.asc/i.test(a.name));
  const stashiSigs = stashiLatest.assets.find((a) => /^signatures-.*\.zip$/i.test(a.name));
  const recPubKey = recoveryLatest.assets.find((a) => /public_key\.asc/i.test(a.name));

  // Normalize Stashi Wallet
  const stashiAssets = [];
  for (const a of stashiLatest.assets) {
    const info = classifyStashiAsset(a.name);
    if (info) stashiAssets.push(makeAssetRecord(a, info.os, info.arch, info.label, info.format, stashiMap, stashiLatest.assets));
  }

  // Normalize Pirate Wallet Lite Recovery
  const recoveryAssets = [];
  for (const a of recoveryLatest.assets) {
    const info = classifyRecoveryAsset(a.name);
    if (info) recoveryAssets.push(makeAssetRecord(a, info.os, info.arch, info.label, info.format, recMap, recoveryLatest.assets));
  }

  const defaultPublicKeyUrl =
    (stashiPubKey && stashiPubKey.browser_download_url) ||
    (recPubKey && recPubKey.browser_download_url) ||
    'https://github.com/PirateNetwork/Stashi-Wallet/releases/latest';

  return {
    syncedAt: new Date().toISOString(),
    stashi: {
      product: 'Stashi Wallet',
      repository: REPOS.stashi,
      tag: stashiLatest.tag_name,
      publishedAt: stashiLatest.published_at,
      publishedDate: (stashiLatest.published_at || '').slice(0, 10),
      releaseUrl: stashiLatest.html_url,
      checksumFileUrl: stashiShaAsset ? stashiShaAsset.browser_download_url : null,
      publicKeyUrl: stashiPubKey ? stashiPubKey.browser_download_url : defaultPublicKeyUrl,
      signaturesBundleUrl: stashiSigs ? stashiSigs.browser_download_url : null,
      assets: sortAssets(stashiAssets),
    },
    treasureChest: {
      product: 'Treasure Chest Full Node Wallet',
      repository: REPOS.pirate,
      tag: pirateLatest.tag_name,
      publishedAt: pirateLatest.published_at,
      publishedDate: (pirateLatest.published_at || '').slice(0, 10),
      releaseUrl: pirateLatest.html_url,
      checksumFileUrl: null,
      publicKeyUrl: piratePubKey ? piratePubKey.browser_download_url : defaultPublicKeyUrl,
      signaturesBundleUrl: pirateSigs ? pirateSigs.browser_download_url : null,
      assets: sortAssets(qtAssets),
    },
    pirateCli: {
      product: 'Pirate Chain CLI Node',
      repository: REPOS.pirate,
      tag: pirateLatest.tag_name,
      publishedAt: pirateLatest.published_at,
      publishedDate: (pirateLatest.published_at || '').slice(0, 10),
      releaseUrl: pirateLatest.html_url,
      checksumFileUrl: null,
      publicKeyUrl: piratePubKey ? piratePubKey.browser_download_url : defaultPublicKeyUrl,
      signaturesBundleUrl: pirateSigs ? pirateSigs.browser_download_url : null,
      assets: sortAssets(cliAssets),
    },
    liteRecovery: {
      product: 'Pirate Wallet Lite Recovery',
      repository: REPOS.recovery,
      tag: recoveryLatest.tag_name,
      publishedAt: recoveryLatest.published_at,
      publishedDate: (recoveryLatest.published_at || '').slice(0, 10),
      releaseUrl: recoveryLatest.html_url,
      checksumFileUrl: recShaAsset ? recShaAsset.browser_download_url : null,
      publicKeyUrl: recPubKey ? recPubKey.browser_download_url : defaultPublicKeyUrl,
      signaturesBundleUrl: null,
      assets: sortAssets(recoveryAssets),
    },
  };
}

function normalizeCachedReleases(data) {
  const migrateAssets = (assets) =>
    sortAssets(
      assets.map((asset) => {
        if (asset.os !== 'linux') return asset;
        const isArm = /arm64|aarch64/i.test(`${asset.name} ${asset.arch}`);
        return { ...asset, os: isArm ? 'linux-arm64' : 'linux-x64' };
      })
    );

  return {
    ...data,
    stashi: { ...data.stashi, assets: migrateAssets(data.stashi.assets) },
    treasureChest: { ...data.treasureChest, assets: migrateAssets(data.treasureChest.assets) },
    pirateCli: { ...data.pirateCli, assets: migrateAssets(data.pirateCli.assets) },
    liteRecovery: { ...data.liteRecovery, assets: migrateAssets(data.liteRecovery.assets) },
  };
}

async function main() {
  const data = FROM_CACHE
    ? normalizeCachedReleases(JSON.parse(readFileSync(DATA_PATH, 'utf8')))
    : await buildReleaseData();
  mkdirSync(dirname(DATA_PATH), { recursive: true });

  // Compare semantic release payload (excluding syncedAt) to avoid noisy commits when nothing changed
  let changed = true;
  if (existsSync(DATA_PATH)) {
    try {
      const prev = JSON.parse(readFileSync(DATA_PATH, 'utf8'));
      const strip = (obj) => JSON.stringify({ ...obj, syncedAt: '' });
      if (strip(prev) === strip(data)) {
        changed = false;
        data.syncedAt = prev.syncedAt;
      }
    } catch (_err) {
      changed = true;
    }
  }

  writeFileSync(DATA_PATH, `${JSON.stringify(data, null, 2)}\n`, 'utf8');

  // Inject pre-rendered HTML into index.html if present
  const homePath = join(ROOT, 'index.html');
  if (existsSync(homePath)) {
    const before = readFileSync(homePath, 'utf8');
    const after = replaceMarkedRegion(before, 'HOME-WALLETS', renderHomeWalletStrip(data));
    if (after !== before) {
      writeFileSync(homePath, after, 'utf8');
      changed = true;
    }
  }

  // Inject pre-rendered HTML & updated JSON-LD into wallets/index.html if present
  const walletsPath = join(ROOT, 'wallets', 'index.html');
  if (existsSync(walletsPath)) {
    const before = readFileSync(walletsPath, 'utf8');
    let after = before;
    after = replaceMarkedRegion(
      after,
      'STASHI',
      renderAssetMatrix(
        data.stashi,
        'stashi',
        'Android builds are also distributed on Google Play; iOS users can use Edge Wallet ARRR while Stashi iOS store review completes.'
      )
    );
    after = replaceMarkedRegion(after, 'TREASURE-CHEST', renderAssetMatrix(data.treasureChest, 'treasure-chest'));
    after = replaceMarkedRegion(after, 'PIRATE-CLI', renderAssetMatrix(data.pirateCli, 'pirate-cli'));
    after = replaceMarkedRegion(after, 'LITE-RECOVERY', renderAssetMatrix(data.liteRecovery, 'lite-recovery'));
    after = updateJsonLdVersions(after, data);
    if (after !== before) {
      writeFileSync(walletsPath, after, 'utf8');
      changed = true;
    }
  }

  if (changed) {
    updateSitemapDates(new Date().toISOString().slice(0, 10));
  }

  console.log(`Synced Stashi ${data.stashi.tag} (${data.stashi.assets.length} assets)`);
  console.log(`Synced Treasure Chest ${data.treasureChest.tag} (${data.treasureChest.assets.length} assets)`);
  console.log(`Synced Pirate CLI ${data.pirateCli.tag} (${data.pirateCli.assets.length} assets)`);
  console.log(`Synced Lite Recovery ${data.liteRecovery.tag} (${data.liteRecovery.assets.length} assets)`);
  console.log(`Files updated: ${changed ? 'yes' : 'no changes'}`);
}

main().catch((err) => {
  console.error('Release sync failed:', err.message);
  process.exit(1);
});
