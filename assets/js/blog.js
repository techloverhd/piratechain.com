/**
 * Pirate Chain Blog Progressive Enhancement (assets/js/blog.js)
 * Zero external dependencies. Static pagination and static /blog/topics/ links
 * work with JavaScript disabled (Tor Safest mode). When JS is enabled, loads
 * the local /blog/search-index.json on demand for instant search & filtering.
 */
(() => {
  'use strict';

  const controls = document.getElementById('blog-controls');
  if (!controls) return;

  const indexUrl = controls.getAttribute('data-search-index');
  const queryInput = document.getElementById('blog-search-input');
  const topicSelect = document.getElementById('blog-topic-select');
  const yearSelect = document.getElementById('blog-year-select');
  const clearBtn = document.getElementById('blog-clear-btn');
  const statusBar = document.getElementById('blog-search-status');
  const statusText = document.getElementById('blog-search-count');
  const staticArchive = document.getElementById('blog-static-archive');
  const searchResults = document.getElementById('blog-search-results');

  if (!indexUrl || !queryInput || !topicSelect || !yearSelect || !staticArchive || !searchResults) {
    return;
  }

  controls.hidden = false;

  let cachedPosts = null;
  let loadingPromise = null;

  async function loadIndex() {
    if (cachedPosts) return cachedPosts;
    if (!loadingPromise) {
      loadingPromise = fetch(indexUrl, { credentials: 'omit' })
        .then((res) => {
          if (!res.ok) throw new Error('Unable to load blog index');
          return res.json();
        })
        .then((data) => {
          cachedPosts = Array.isArray(data) ? data : [];
          return cachedPosts;
        });
    }
    return loadingPromise;
  }

  function buildCard(post) {
    const article = document.createElement('article');
    article.className = 'blog-card';

    const mediaLink = document.createElement('a');
    mediaLink.className = post.cover ? 'blog-card-media' : 'blog-card-media blog-card-media-placeholder';
    mediaLink.href = post.url;
    mediaLink.setAttribute('aria-hidden', 'true');
    mediaLink.tabIndex = -1;

    const img = document.createElement('img');
    img.src = post.cover || '/assets/img/pirate-p.svg';
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    if (post.coverWidth && post.coverHeight) {
      img.width = post.coverWidth;
      img.height = post.coverHeight;
    } else {
      img.width = 72;
      img.height = 72;
    }
    mediaLink.appendChild(img);

    const body = document.createElement('div');
    body.className = 'blog-card-body';

    const meta = document.createElement('div');
    meta.className = 'blog-meta-row';
    const time = document.createElement('time');
    time.dateTime = post.date;
    time.textContent = post.dateLabel;
    const sep1 = document.createElement('span');
    sep1.className = 'blog-meta-sep';
    sep1.setAttribute('aria-hidden', 'true');
    sep1.textContent = '/';
    const author = document.createElement('span');
    author.textContent = post.author;
    const sep2 = document.createElement('span');
    sep2.className = 'blog-meta-sep';
    sep2.setAttribute('aria-hidden', 'true');
    sep2.textContent = '/';
    const read = document.createElement('span');
    read.textContent = `${post.readingMinutes} min read`;
    meta.append(time, sep1, author, sep2, read);

    const heading = document.createElement('h3');
    const titleLink = document.createElement('a');
    titleLink.href = post.url;
    titleLink.textContent = post.title;
    heading.appendChild(titleLink);

    const excerpt = document.createElement('p');
    excerpt.className = 'blog-card-excerpt';
    excerpt.textContent = post.excerpt;

    const footer = document.createElement('div');
    footer.className = 'blog-card-footer';

    const badges = document.createElement('div');
    badges.className = 'badge-row';
    for (const topic of post.topics.slice(0, 2)) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = topic;
      badges.appendChild(badge);
    }

    const more = document.createElement('a');
    more.className = 'text-link';
    more.href = post.url;
    more.textContent = 'Read article';

    footer.append(badges, more);
    body.append(meta, heading, excerpt, footer);
    article.append(mediaLink, body);
    return article;
  }

  function hasActiveFilter() {
    return Boolean(queryInput.value.trim() || topicSelect.value || yearSelect.value);
  }

  function syncUrl() {
    const url = new URL(window.location.href);
    const q = queryInput.value.trim();
    if (q) url.searchParams.set('q', q);
    else url.searchParams.delete('q');
    if (topicSelect.value) url.searchParams.set('topic', topicSelect.value);
    else url.searchParams.delete('topic');
    if (yearSelect.value) url.searchParams.set('year', yearSelect.value);
    else url.searchParams.delete('year');
    if (url.href !== window.location.href) {
      window.history.replaceState(null, '', url);
    }
  }

  async function applyFilters() {
    syncUrl();
    if (!hasActiveFilter()) {
      staticArchive.hidden = false;
      searchResults.hidden = true;
      searchResults.replaceChildren();
      if (statusBar) statusBar.hidden = true;
      return;
    }

    staticArchive.hidden = true;
    searchResults.hidden = false;
    if (statusBar) statusBar.hidden = false;
    if (statusText) statusText.textContent = 'Searching archive...';

    try {
      const posts = await loadIndex();
      const q = queryInput.value.trim().toLowerCase();
      const topic = topicSelect.value;
      const year = yearSelect.value;

      const matches = posts.filter((post) => {
        if (topic && !post.topics.includes(topic)) return false;
        if (year && !post.date.startsWith(year)) return false;
        if (q) {
          const hay = `${post.title} ${post.excerpt} ${post.author} ${post.topics.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      searchResults.replaceChildren();
      if (matches.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'callout';
        const msg = document.createElement('p');
        msg.textContent = 'No articles matched your current filters. Clear filters to view the full archive.';
        empty.appendChild(msg);
        searchResults.appendChild(empty);
      } else {
        const grid = document.createElement('div');
        grid.className = 'blog-grid';
        for (const post of matches) {
          grid.appendChild(buildCard(post));
        }
        searchResults.appendChild(grid);
      }

      if (statusText) {
        statusText.textContent = `Showing ${matches.length} matching ${matches.length === 1 ? 'article' : 'articles'}`;
      }
    } catch (_err) {
      if (statusText) statusText.textContent = 'Search index unavailable. Browse static pages below.';
      staticArchive.hidden = false;
      searchResults.hidden = true;
    }
  }

  let debounceTimer = null;
  queryInput.addEventListener('input', () => {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(applyFilters, 140);
  });
  topicSelect.addEventListener('change', applyFilters);
  yearSelect.addEventListener('change', applyFilters);
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      queryInput.value = '';
      topicSelect.value = '';
      yearSelect.value = '';
      applyFilters();
      queryInput.focus();
    });
  }

  // Restore initial filters from query string if shared via link
  const params = new URLSearchParams(window.location.search);
  const initialQ = params.get('q') || '';
  const initialTopic = params.get('topic') || '';
  const initialYear = params.get('year') || '';
  if (initialQ || initialTopic || initialYear) {
    queryInput.value = initialQ;
    topicSelect.value = initialTopic;
    yearSelect.value = initialYear;
    applyFilters();
  }
})();
