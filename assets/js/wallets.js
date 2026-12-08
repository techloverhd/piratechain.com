/**
 * Pirate Chain Wallets Enhancement (assets/js/wallets.js)
 * Local-only OS detection (zero network telemetry), platform tab filtering,
 * and SHA-256 / GPG verification command helpers backed by /data/releases.json.
 */
(() => {
  'use strict';

  function detectOS() {
    const ua = (navigator.userAgent || '').toLowerCase();
    const platform = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
    const combined = `${ua} ${platform}`;

    if (/android/.test(combined)) return 'android';
    if (/iphone|ipad|ipod/.test(combined)) return 'ios';
    if (/mac|darwin/.test(combined)) return 'macos';
    if (/win/.test(combined)) return 'windows';
    if (/linux|x11/.test(combined)) return 'linux';
    return 'all';
  }

  function buildVerifyCommand(os, filename, sha256) {
    if (os === 'windows') {
      return `Get-FileHash .\\${filename} -Algorithm SHA256  # Expected: ${sha256}`;
    }
    if (os === 'macos') {
      return `shasum -a 256 "${filename}"  # Expected: ${sha256}`;
    }
    return `echo "${sha256}  ${filename}" | sha256sum -c -`;
  }

  const detectedOS = detectOS();

  /* Enhance OS badge banner if present */
  const osNote = document.querySelector('[data-os-detected]');
  if (osNote && detectedOS !== 'all') {
    const labelMap = {
      windows: 'Windows',
      macos: 'macOS',
      linux: 'Linux',
      android: 'Android',
      ios: 'iOS',
    };
    osNote.textContent = `Detected locally: ${labelMap[detectedOS] || detectedOS}. Highlighting matching downloads below (all platforms remain one click away).`;
    osNote.hidden = false;
  }

  /* Bind each wallet release matrix container */
  document.querySelectorAll('[data-wallet-matrix]').forEach((container) => {
    const tabs = Array.from(container.querySelectorAll('[data-os-tab]'));
    const rows = Array.from(container.querySelectorAll('[data-os-item]'));
    if (tabs.length === 0 || rows.length === 0) return;

    function applyFilter(selectedOs) {
      tabs.forEach((tab) => {
        const isActive = tab.getAttribute('data-os-tab') === selectedOs;
        tab.setAttribute('aria-selected', String(isActive));
        tab.classList.toggle('is-active', isActive);
      });

      rows.forEach((row) => {
        const rowOs = row.getAttribute('data-os-item');
        const matches = selectedOs === 'all' || rowOs === selectedOs;
        row.hidden = !matches;
        row.classList.toggle('is-detected', detectedOS !== 'all' && rowOs === detectedOS);
      });
    }

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        applyFilter(tab.getAttribute('data-os-tab') || 'all');
      });
    });

    /* Auto-select detected OS only if this wallet actually has downloads for it */
    const hasMatch =
      detectedOS !== 'all' &&
      tabs.some((t) => t.getAttribute('data-os-tab') === detectedOS) &&
      rows.some((r) => r.getAttribute('data-os-item') === detectedOS);

    applyFilter(hasMatch ? detectedOS : 'all');
  });

  /* Upgrade verify command buttons using live releases.json if accessible */
  const releasesUrl = document.body.getAttribute('data-releases-url') || '/data/releases.json';
  fetch(releasesUrl, { cache: 'no-cache' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data) return;
      document.querySelectorAll('[data-release-synced]').forEach((el) => {
        if (data.syncedAt) {
          el.textContent = `Release metadata synced ${data.syncedAt.slice(0, 10)} UTC`;
        }
      });

      document.querySelectorAll('[data-verify-cmd]').forEach((btn) => {
        const os = btn.getAttribute('data-verify-os') || 'linux';
        const file = btn.getAttribute('data-verify-file') || '';
        const sha = btn.getAttribute('data-verify-sha') || '';
        if (file && sha) {
          btn.setAttribute('data-copy-text', buildVerifyCommand(os, file, sha));
        }
      });
    })
    .catch(() => {
      // Pre-rendered static HTML remains fully functional offline and in Tor Safest mode
    });
})();
