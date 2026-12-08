/**
 * Pirate Chain Wallets Enhancement (assets/js/wallets.js)
 * Local-only OS detection (zero network telemetry), on-demand OS filtering
 * (shows only the detected or user-selected OS downloads), and SHA-256 / GPG
 * verification command helpers backed by /data/releases.json.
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
    return null;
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
  const labelMap = {
    windows: 'Windows',
    macos: 'macOS',
    linux: 'Linux',
    android: 'Android',
    ios: 'iOS',
  };

  /* Enhance OS badge banner if present */
  const osNote = document.querySelector('[data-os-detected]');
  if (osNote && detectedOS && labelMap[detectedOS]) {
    osNote.textContent = `${labelMap[detectedOS]} detected!`;
    osNote.hidden = false;
  }

  /* Bind each wallet release matrix container:
     Only show downloads for the detected OS or the OS clicked by the user. */
  document.querySelectorAll('[data-wallet-matrix]').forEach((container) => {
    const tabs = Array.from(container.querySelectorAll('[data-os-tab]'));
    const rows = Array.from(container.querySelectorAll('[data-os-item]'));
    const promptEl = container.querySelector('[data-os-prompt]');
    if (tabs.length === 0 || rows.length === 0) return;

    function applyFilter(selectedOs) {
      let visibleCount = 0;

      tabs.forEach((tab) => {
        const isActive = Boolean(selectedOs) && tab.getAttribute('data-os-tab') === selectedOs;
        tab.setAttribute('aria-selected', String(isActive));
        tab.classList.toggle('is-active', isActive);
      });

      rows.forEach((row) => {
        const rowOs = row.getAttribute('data-os-item');
        const matches = Boolean(selectedOs) && rowOs === selectedOs;
        row.hidden = !matches;
        row.classList.toggle('is-detected', Boolean(detectedOS) && matches && rowOs === detectedOS);
        if (matches) visibleCount++;
      });

      if (promptEl) {
        promptEl.hidden = visibleCount > 0;
      }
    }

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const chosen = tab.getAttribute('data-os-tab');
        applyFilter(chosen || null);
      });
    });

    /* Auto-select ONLY if the user's detected OS has matching builds in this wallet.
       Otherwise keep all rows hidden until the user clicks an OS button. */
    const hasMatch =
      Boolean(detectedOS) &&
      tabs.some((t) => t.getAttribute('data-os-tab') === detectedOS) &&
      rows.some((r) => r.getAttribute('data-os-item') === detectedOS);

    applyFilter(hasMatch ? detectedOS : null);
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
