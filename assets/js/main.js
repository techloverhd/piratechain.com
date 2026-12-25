/**
 * Pirate Chain (piratechain.com)
 * Progressive enhancement layer: mobile navigation, donation/text copy UX,
 * and reduced-motion-aware scroll reveals. Zero external dependencies.
 */
(() => {
  'use strict';

  const root = document.documentElement;
  root.classList.add('js-enabled');

  /* -----------------------------------------------------------------------
     1. Accessible Mobile Navigation Drawer (<details class="mobile-nav">)
     ----------------------------------------------------------------------- */
  const mobileNav = document.querySelector('.mobile-nav');
  if (mobileNav) {
    document.addEventListener('click', (event) => {
      if (mobileNav.open && !mobileNav.contains(event.target)) {
        mobileNav.open = false;
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && mobileNav.open) {
        mobileNav.open = false;
        const summary = mobileNav.querySelector('summary');
        if (summary) summary.focus();
      }
    });

    mobileNav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        mobileNav.open = false;
      });
    });
  }

  /* -----------------------------------------------------------------------
     2. Clipboard Copy Helper with Fallback
     ----------------------------------------------------------------------- */
  async function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_err) {
        // Fall through to textarea fallback
      }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_err) {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  const ICON_CHECK =
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
    '<path d="M3 8.5L6.5 12L13 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  const ICON_COPY =
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
    '<rect x="5" y="5" width="8.5" height="8.5" rx="1.5" stroke="currentColor" stroke-width="1.5"/>' +
    '<path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2H3.5A1.5 1.5 0 0 0 2 3.5V9.5A1.5 1.5 0 0 0 3.5 11H5" stroke="currentColor" stroke-width="1.5"/>' +
    '</svg>';

  /* Primary Donation Card Copy Buttons */
  document.querySelectorAll('[data-copy-donation]').forEach((btn) => {
    const targetId = btn.getAttribute('data-copy-donation');
    const statusId = btn.getAttribute('data-copy-status');
    const defaultLabel = btn.getAttribute('data-label-default') || 'Copy Address';
    const copiedLabel = btn.getAttribute('data-label-copied') || 'Address Copied';
    let resetTimer = null;

    btn.addEventListener('click', async () => {
      const field = targetId ? document.getElementById(targetId) : null;
      const value = field
        ? ('value' in field ? field.value : field.textContent || '').trim()
        : (btn.getAttribute('data-copy-value') || '').trim();
      if (!value) return;

      const ok = await copyToClipboard(value);
      const statusEl = statusId ? document.getElementById(statusId) : null;

      if (ok) {
        btn.classList.add('is-copied');
        btn.innerHTML = `${ICON_CHECK}<span>${copiedLabel}</span>`;
        if (statusEl) {
          statusEl.textContent = 'Official Pirate Chain donation address copied to clipboard.';
        }
        if (resetTimer) window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(() => {
          btn.classList.remove('is-copied');
          btn.innerHTML = `${ICON_COPY}<span>${defaultLabel}</span>`;
          if (statusEl) statusEl.textContent = '';
        }, 2500);
      } else if (statusEl) {
        statusEl.textContent = 'Select and copy the address manually from the field.';
      }
    });
  });

  /* Generic Mini & Icon Copy Buttons (Checksums, Viewing Keys, CLI Commands) */
  document.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-copy-text]');
    if (!btn) return;
    const text = btn.getAttribute('data-copy-text');
    if (!text) return;

    const ok = await copyToClipboard(text);
    if (!ok) return;

    const isIconBtn = btn.hasAttribute('data-copy-icon');
    const existingTimer = Number(btn.getAttribute('data-timer-id') || 0);
    if (existingTimer) window.clearTimeout(existingTimer);

    if (isIconBtn) {
      const originalAria = btn.getAttribute('data-original-aria') || btn.getAttribute('aria-label') || 'Copy command';
      btn.setAttribute('data-original-aria', originalAria);
      btn.classList.add('is-copied');
      btn.innerHTML = ICON_CHECK;
      btn.setAttribute('aria-label', 'Copied to clipboard');
      btn.setAttribute('title', 'Copied');

      const id = window.setTimeout(() => {
        btn.classList.remove('is-copied');
        btn.innerHTML = ICON_COPY;
        btn.setAttribute('aria-label', originalAria);
        btn.setAttribute('title', originalAria);
      }, 2200);
      btn.setAttribute('data-timer-id', String(id));
      return;
    }

    const original = btn.getAttribute('data-original-label') || btn.textContent;
    btn.setAttribute('data-original-label', original);
    btn.classList.add('is-copied');
    btn.textContent = 'Copied';

    const id = window.setTimeout(() => {
      btn.classList.remove('is-copied');
      btn.textContent = original;
    }, 2200);
    btn.setAttribute('data-timer-id', String(id));
  });

  /* -----------------------------------------------------------------------
     3. Accessible Motion Controls (Hero & Shielded Transfer Animations)
     ----------------------------------------------------------------------- */
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('[data-motion-control]').forEach((btn) => {
    const targetId = btn.getAttribute('aria-controls');
    const container = targetId ? document.getElementById(targetId) : null;
    if (!container) return;

    if (!reducedMotion) {
      container.classList.add('motion-ready');
      btn.hidden = false;
    }

    const kind = btn.getAttribute('data-motion-control') || 'page';
    btn.addEventListener('click', () => {
      const paused = container.hasAttribute('data-motion-paused');
      if (paused) {
        container.removeAttribute('data-motion-paused');
        btn.setAttribute('aria-label', `Pause ${kind} animation`);
      } else {
        container.setAttribute('data-motion-paused', '');
        btn.setAttribute('aria-label', `Resume ${kind} animation`);
      }
    });
  });

  /* -----------------------------------------------------------------------
     4. Subtle Scroll Reveal (Respects prefers-reduced-motion)
     ----------------------------------------------------------------------- */
  const revealNodes = document.querySelectorAll('[data-reveal]');
  if (revealNodes.length > 0) {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || !('IntersectionObserver' in window)) {
      revealNodes.forEach((el) => el.classList.add('is-visible'));
    } else {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              observer.unobserve(entry.target);
            }
          });
        },
        { rootMargin: '0px 0px -6% 0px', threshold: 0.05 }
      );
      revealNodes.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.96) {
          el.classList.add('is-visible');
        } else {
          observer.observe(el);
        }
      });
    }
  }
})();
