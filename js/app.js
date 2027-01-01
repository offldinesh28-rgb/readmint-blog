/**
 * ReadMint — Production Frontend Client (Wesper Reference-Matched Layout)
 */

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (HTTP ${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function formatArticleDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });
}

function articleThumb(a, w = 800) {
  return a.featured_image || `https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=${w}&q=80`;
}

function authorBylineHtml(a) {
  const dateStr = formatArticleDate(a.published_at || a.created_at);
  const authorLink = a.author_username
    ? `<a href="/author/${encodeURIComponent(a.author_username)}/">${escapeHtml(a.author_name)}</a>`
    : `<strong>${escapeHtml(a.author_name)}</strong>`;
  return `<div class="wesper-meta-line">BY ${authorLink} &bull; ${escapeHtml(dateStr)}</div>`;
}

function renderWesperListCardHtml(a) {
  const thumb = articleThumb(a, 700);
  return `
    <article class="wesper-list-card">
      <a href="/blog/${encodeURIComponent(a.slug)}/" class="wesper-list-thumb">
        <img src="${escapeHtml(thumb)}" alt="${escapeHtml(a.image_alt || a.title)}" loading="lazy" />
      </a>
      <div>
        <a href="/category/${encodeURIComponent(a.category_slug)}/" class="wesper-cat-label">${escapeHtml(a.category_name || a.category_slug)}</a>
        <h2 class="wesper-list-title"><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></h2>
        <p class="wesper-list-excerpt">${escapeHtml(a.excerpt)}</p>
        ${authorBylineHtml(a)}
      </div>
    </article>
  `;
}

function renderArticleCardHtml(a) {
  const thumb = articleThumb(a, 700);
  return `
    <article>
      <a href="/blog/${encodeURIComponent(a.slug)}/" class="wesper-grid-thumb-43" style="display:block;">
        <img src="${escapeHtml(thumb)}" alt="${escapeHtml(a.image_alt || a.title)}" loading="lazy" />
      </a>
      <a href="/category/${encodeURIComponent(a.category_slug)}/" class="wesper-cat-label">${escapeHtml(a.category_name || a.category_slug)}</a>
      <h3 style="margin:0 0 8px; font-size:1.02rem; font-weight:700; line-height:1.35;">
        <a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a>
      </h3>
      ${a.excerpt ? `<p class="wesper-list-excerpt" style="font-size:0.86rem; margin-bottom:8px;">${escapeHtml(a.excerpt)}</p>` : ''}
      ${authorBylineHtml(a)}
    </article>
  `;
}

document.addEventListener('DOMContentLoaded', async () => {
  // 0. Live Utility Date
  document.querySelectorAll('[data-current-date]').forEach((el) => {
    el.textContent = new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  });

  // 1. Mobile Navigation Toggle
  const menuToggle = document.querySelector('[data-menu-toggle]');
  const navContainer = document.querySelector('[data-nav-container]');
  if (menuToggle && navContainer) {
    menuToggle.addEventListener('click', () => {
      const isOpen = navContainer.classList.toggle('open');
      menuToggle.setAttribute('aria-expanded', String(isOpen));
    });
  }

  // 1b. Side Drawer Toggle
  const drawer = document.querySelector('[data-side-drawer]');
  const drawerBackdrop = document.querySelector('[data-side-drawer-backdrop]');
  const drawerTriggers = document.querySelectorAll('[data-side-drawer-toggle]');
  const drawerCloses = document.querySelectorAll('[data-side-drawer-close]');
  function setDrawer(open) {
    if (!drawer || !drawerBackdrop) return;
    drawer.classList.toggle('open', open);
    drawerBackdrop.classList.toggle('open', open);
    drawer.setAttribute('aria-hidden', String(!open));
  }
  drawerTriggers.forEach((btn) => btn.addEventListener('click', () => setDrawer(true)));
  drawerCloses.forEach((btn) => btn.addEventListener('click', () => setDrawer(false)));
  if (drawerBackdrop) drawerBackdrop.addEventListener('click', () => setDrawer(false));

  // 1c. Header Search Bar Toggle
  const searchToggle = document.querySelector('[data-search-toggle]');
  const searchBar = document.querySelector('[data-search-bar]');
  if (searchToggle && searchBar) {
    searchToggle.addEventListener('click', () => {
      const isOpen = searchBar.classList.toggle('open');
      searchToggle.setAttribute('aria-expanded', String(isOpen));
      if (isOpen) {
        const inp = searchBar.querySelector('input');
        if (inp) inp.focus();
      }
    });
  }

  // 2. Sync Auth Session State
  let currentUser = null;
  try {
    const me = await apiFetch('/api/auth/me');
    if (me.authenticated) currentUser = me.user;
  } catch {
    currentUser = null;
  }

  document.querySelectorAll('[data-auth-slot]').forEach((slot) => {
    if (currentUser) {
      const dest = currentUser.role === 'super_admin' ? '/admin.html' : '/dashboard.html';
      slot.innerHTML = `<a href="${dest}" class="user-pill">${escapeHtml(currentUser.full_name)}</a>`;
    }
  });

  // 3. Fetch Shared Categories & Articles
  let cachedCategories = [];
  let cachedRecent = [];
  let cachedPopular = [];

  try {
    const [catRes, recRes, popRes] = await Promise.all([
      apiFetch('/api/categories'),
      apiFetch('/api/articles?sort=recent&limit=30'),
      apiFetch('/api/articles?sort=popular&limit=8')
    ]);
    cachedCategories = catRes.categories || [];
    cachedRecent = recRes.articles || [];
    cachedPopular = popRes.articles || [];
  } catch {}

  // 3b. Mega Menu (Exact Reference: Clean left category list + 4-col grid + < > arrows)
  const megaCatsEl = document.querySelector('[data-mega-cats]');
  const megaPostsEl = document.querySelector('[data-mega-posts]');
  const megaPrevBtn = document.querySelector('[data-mega-prev]');
  const megaNextBtn = document.querySelector('[data-mega-next]');
  if (megaCatsEl && megaPostsEl) {
    let megaCatSlug = '';
    let megaOffset = 0;

    megaCatsEl.innerHTML = cachedCategories.map((c, idx) => `
      <li><a href="/category/${encodeURIComponent(c.slug)}/" data-mega-cat-link="${escapeHtml(c.slug)}" class="${idx === 0 ? 'active' : ''}">${escapeHtml(c.name)}</a></li>
    `).join('');

    function renderMegaGrid() {
      const pool = megaCatSlug
        ? cachedRecent.filter((a) => a.category_slug === megaCatSlug)
        : cachedRecent;
      const source = pool.length ? pool : cachedRecent;
      if (!source.length) {
        megaPostsEl.innerHTML = '<p style="grid-column:1/-1; color:#666666; font-size:0.9rem;">No published articles yet. <a href="/write-for-us.html" style="color:var(--wesper-red); text-decoration:underline;">Submit an article</a>.</p>';
        return;
      }
      const slice = source.slice(megaOffset, megaOffset + 4);
      megaPostsEl.innerHTML = slice.map((a) => `
        <article>
          <a href="/blog/${encodeURIComponent(a.slug)}/" class="wesper-mega-card-thumb" style="display:block;">
            <img src="${escapeHtml(articleThumb(a, 500))}" alt="${escapeHtml(a.image_alt || a.title)}" loading="lazy" />
          </a>
          <a href="/category/${encodeURIComponent(a.category_slug)}/" class="wesper-cat-label">${escapeHtml(a.category_name || a.category_slug)}</a>
          <h4 style="margin:0 0 6px; font-size:0.92rem; font-weight:700; line-height:1.35;">
            <a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a>
          </h4>
          ${authorBylineHtml(a)}
        </article>
      `).join('');
    }

    renderMegaGrid();
    megaCatsEl.querySelectorAll('[data-mega-cat-link]').forEach((link) => {
      link.addEventListener('mouseenter', () => {
        megaCatsEl.querySelectorAll('a').forEach((a) => a.classList.remove('active'));
        link.classList.add('active');
        megaCatSlug = link.dataset.megaCatLink;
        megaOffset = 0;
        renderMegaGrid();
      });
    });

    if (megaPrevBtn) {
      megaPrevBtn.addEventListener('click', () => {
        megaOffset = Math.max(0, megaOffset - 4);
        renderMegaGrid();
      });
    }
    if (megaNextBtn) {
      megaNextBtn.addEventListener('click', () => {
        const pool = megaCatSlug ? cachedRecent.filter((a) => a.category_slug === megaCatSlug) : cachedRecent;
        const source = pool.length ? pool : cachedRecent;
        if (megaOffset + 4 < source.length) {
          megaOffset += 4;
          renderMegaGrid();
        }
      });
    }
  }

  // 3c. Side Drawer Recent Posts & Categories
  const drawerPostsEl = document.querySelector('[data-drawer-recent-posts]');
  if (drawerPostsEl) {
    drawerPostsEl.innerHTML = cachedRecent.length
      ? cachedRecent.slice(0, 4).map((a) => `
          <div class="sidebar-post-item" style="border-bottom:1px solid #e5e5e5;">
            <a href="/blog/${encodeURIComponent(a.slug)}/" class="sidebar-post-thumb" style="border-radius:0;">
              <img src="${escapeHtml(articleThumb(a, 300))}" alt="${escapeHtml(a.title)}" loading="lazy" />
            </a>
            <div>
              <span class="wesper-cat-label" style="margin-bottom:2px;">${escapeHtml(a.category_name || a.category_slug)}</span>
              <div class="sidebar-post-title"><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></div>
              <div class="wesper-meta-line">${escapeHtml(formatArticleDate(a.published_at || a.created_at))}</div>
            </div>
          </div>
        `).join('')
      : '<p style="font-size:0.86rem; color:#666666;">No published articles yet.</p>';
  }

  // 3d. Wesper Sidebar Widgets (Recent Posts, Trending/Popular, Categories with Black Count Squares)
  function renderCompactSidebarList(el, list) {
    if (!el) return;
    el.innerHTML = list.length
      ? list.slice(0, 4).map((a) => `
          <div class="wesper-hero-mini-row" style="grid-template-columns:81px minmax(0,1fr);">
            <a href="/blog/${encodeURIComponent(a.slug)}/" class="wesper-hero-mini-thumb" style="width:81px; height:81px;">
              <img src="${escapeHtml(articleThumb(a, 300))}" alt="${escapeHtml(a.image_alt || a.title)}" loading="lazy" />
            </a>
            <div>
              <a href="/category/${encodeURIComponent(a.category_slug)}/" class="wesper-cat-label" style="margin-bottom:2px;">${escapeHtml(a.category_name || a.category_slug)}</a>
              <h4 style="margin:0 0 4px; font-size:0.9rem; font-weight:700; line-height:1.35;">
                <a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a>
              </h4>
              <div class="wesper-meta-line">${escapeHtml(formatArticleDate(a.published_at || a.created_at))}</div>
            </div>
          </div>
        `).join('')
      : '<p style="font-size:0.88rem; color:#666666; margin:0;">No published articles yet.</p>';
  }

  document.querySelectorAll('[data-sidebar-recent]').forEach((el) => renderCompactSidebarList(el, cachedRecent));
  document.querySelectorAll('[data-sidebar-popular]').forEach((el) => renderCompactSidebarList(el, cachedPopular));
  document.querySelectorAll('[data-sidebar-categories]').forEach((el) => {
    el.innerHTML = cachedCategories.map((c) => `
      <a href="/category/${encodeURIComponent(c.slug)}/" class="wesper-cat-row">
        <span>&rsaquo; ${escapeHtml(c.name)}</span>
        <span class="wesper-cat-square">${c.article_count || 0}</span>
      </a>
    `).join('');
  });

  // 4. Homepage Wesper Sections (Dynamic from DB, zero hardcoded dummy posts)
  const storyStripEl = document.querySelector('[data-wesper-story-strip]');
  if (storyStripEl) {
    if (cachedRecent.length) {
      storyStripEl.innerHTML = `<div class="wesper-story-grid">${cachedRecent.slice(0, 4).map((a) => `
        <article class="wesper-story-item">
          <a href="/blog/${encodeURIComponent(a.slug)}/" class="wesper-story-thumb">
            <img src="${escapeHtml(articleThumb(a, 300))}" alt="${escapeHtml(a.image_alt || a.title)}" loading="eager" />
          </a>
          <div>
            <a href="/category/${encodeURIComponent(a.category_slug)}/" class="wesper-cat-label" style="margin-bottom:2px;">${escapeHtml(a.category_name || a.category_slug)}</a>
            <h3 class="wesper-story-title"><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></h3>
          </div>
        </article>
      `).join('')}</div>`;
    } else {
      storyStripEl.style.display = 'none';
    }
  }

  const hero3ColEl = document.querySelector('[data-wesper-hero]');
  if (hero3ColEl) {
    if (cachedRecent.length > 0) {
      const center = cachedRecent[0];
      const leftPosts = cachedRecent.slice(1, 3);
      const rightPosts = cachedRecent.slice(3, 9);
      hero3ColEl.innerHTML = `
        <div class="wesper-hero-3col">
          <div class="wesper-hero-left">
            ${(leftPosts.length ? leftPosts : [center]).map((a) => `
              <article>
                <a href="/blog/${encodeURIComponent(a.slug)}/" class="wesper-hero-card-thumb" style="display:block;">
                  <img src="${escapeHtml(articleThumb(a, 600))}" alt="${escapeHtml(a.image_alt || a.title)}" loading="eager" />
                </a>
                <a href="/category/${encodeURIComponent(a.category_slug)}/" class="wesper-cat-label">${escapeHtml(a.category_name || a.category_slug)}</a>
                <h3 style="margin:0 0 6px; font-size:1.05rem; font-weight:800; line-height:1.3;">
                  <a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a>
                </h3>
                ${authorBylineHtml(a)}
              </article>
            `).join('')}
          </div>

          <div class="wesper-hero-center">
            <article>
              <a href="/blog/${encodeURIComponent(center.slug)}/" class="wesper-hero-center-thumb" style="display:block;">
                <img src="${escapeHtml(articleThumb(center, 1000))}" alt="${escapeHtml(center.image_alt || center.title)}" loading="eager" />
              </a>
              <a href="/category/${encodeURIComponent(center.category_slug)}/" class="wesper-cat-label">${escapeHtml(center.category_name || center.category_slug)}</a>
              <h1 class="wesper-hero-center-title"><a href="/blog/${encodeURIComponent(center.slug)}/">${escapeHtml(center.title)}</a></h1>
              <p class="wesper-list-excerpt" style="max-width:480px; margin:0 auto 12px;">${escapeHtml(center.excerpt)}</p>
              ${authorBylineHtml(center)}
            </article>
          </div>

          <div class="wesper-hero-right">
            ${(rightPosts.length ? rightPosts : cachedRecent.slice(0, 6)).map((a) => `
              <article class="wesper-hero-mini-row">
                <div>
                  <h3 style="margin:0 0 6px; font-size:0.9rem; font-weight:700; line-height:1.35;">
                    <a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a>
                  </h3>
                  <div class="wesper-meta-line">${escapeHtml(formatArticleDate(a.published_at || a.created_at))}</div>
                </div>
                <a href="/blog/${encodeURIComponent(a.slug)}/" class="wesper-hero-mini-thumb">
                  <img src="${escapeHtml(articleThumb(a, 300))}" alt="${escapeHtml(a.image_alt || a.title)}" loading="eager" />
                </a>
              </article>
            `).join('')}
          </div>
        </div>
      `;
    } else {
      hero3ColEl.innerHTML = `
        <div style="text-align:center; padding:48px 20px; border:1px solid var(--wesper-border); background:#ffffff;">
          <span class="wesper-cat-label">READMINT EDITORIAL</span>
          <h1 style="margin:0 0 12px; font-size:2rem; font-weight:800;">Fresh Reads. New Perspectives.</h1>
          <p style="max-width:580px; margin:0 auto 22px; color:#666666;">
            Welcome to ReadMint. Publish articles from the Contributor or Super Admin dashboard to populate the Featured Hero, Top Story, Popular Articles, and Category sections dynamically.
          </p>
          <div style="display:flex; justify-content:center; gap:12px; flex-wrap:wrap;">
            <a href="/write-for-us.html" class="wesper-subscribe-btn">Write for Us</a>
            <a href="/login/" class="btn btn-outline" style="border-radius:0;">Login / Register</a>
          </div>
        </div>
      `;
    }
  }

  const topStoryEl = document.querySelector('[data-wesper-top-story]');
  if (topStoryEl && cachedRecent.length) {
    topStoryEl.innerHTML = `
      <div class="wesper-rule-heading"><h2>Top Story</h2></div>
      <div class="wesper-5col-grid">
        ${cachedRecent.slice(0, 10).map((a) => `
          <article>
            <a href="/blog/${encodeURIComponent(a.slug)}/" class="wesper-grid-thumb-43" style="display:block;">
              <img src="${escapeHtml(articleThumb(a, 500))}" alt="${escapeHtml(a.image_alt || a.title)}" loading="lazy" />
            </a>
            <a href="/category/${encodeURIComponent(a.category_slug)}/" class="wesper-cat-label">${escapeHtml(a.category_name || a.category_slug)}</a>
            <h3 style="margin:0 0 6px; font-size:0.94rem; font-weight:700; line-height:1.35;">
              <a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a>
            </h3>
            <div class="wesper-meta-line">${escapeHtml(formatArticleDate(a.published_at || a.created_at))}</div>
          </article>
        `).join('')}
      </div>
    `;
  }

  const popularSplitEl = document.querySelector('[data-wesper-popular-split]');
  if (popularSplitEl && cachedPopular.length) {
    const mainPop = cachedPopular[0];
    const subPop = cachedPopular.slice(1, 5);
    popularSplitEl.innerHTML = `
      <div class="wesper-rule-heading"><h2>Popular Articles</h2></div>
      <div class="wesper-popular-split">
        <article>
          <a href="/blog/${encodeURIComponent(mainPop.slug)}/" class="wesper-hero-center-thumb" style="display:block;">
            <img src="${escapeHtml(articleThumb(mainPop, 900))}" alt="${escapeHtml(mainPop.image_alt || mainPop.title)}" loading="lazy" />
          </a>
          <a href="/category/${encodeURIComponent(mainPop.category_slug)}/" class="wesper-cat-label">${escapeHtml(mainPop.category_name || mainPop.category_slug)}</a>
          <h3 style="margin:4px 0 10px; font-size:1.45rem; font-weight:800; line-height:1.28;">
            <a href="/blog/${encodeURIComponent(mainPop.slug)}/">${escapeHtml(mainPop.title)}</a>
          </h3>
          <p class="wesper-list-excerpt">${escapeHtml(mainPop.excerpt)}</p>
          ${authorBylineHtml(mainPop)}
        </article>
        <div class="wesper-popular-2x2">
          ${subPop.map((a) => `
            <article>
              <a href="/blog/${encodeURIComponent(a.slug)}/" class="wesper-grid-thumb-43" style="display:block;">
                <img src="${escapeHtml(articleThumb(a, 500))}" alt="${escapeHtml(a.image_alt || a.title)}" loading="lazy" />
              </a>
              <a href="/category/${encodeURIComponent(a.category_slug)}/" class="wesper-cat-label">${escapeHtml(a.category_name || a.category_slug)}</a>
              <h3 style="margin:0 0 6px; font-size:0.96rem; font-weight:700; line-height:1.35;">
                <a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a>
              </h3>
              ${authorBylineHtml(a)}
            </article>
          `).join('')}
        </div>
      </div>
    `;
  }

  const miniGridEl = document.querySelector('[data-wesper-mini-grid]');
  if (miniGridEl && cachedRecent.length > 4) {
    miniGridEl.innerHTML = `<div class="wesper-4col-mini-grid">${cachedRecent.slice(0, 8).map((a) => `
      <article class="wesper-mini-square-item">
        <a href="/blog/${encodeURIComponent(a.slug)}/" class="wesper-mini-square-thumb">
          <img src="${escapeHtml(articleThumb(a, 300))}" alt="${escapeHtml(a.image_alt || a.title)}" loading="lazy" />
        </a>
        <div>
          <a href="/category/${encodeURIComponent(a.category_slug)}/" class="wesper-cat-label" style="margin-bottom:2px;">${escapeHtml(a.category_name || a.category_slug)}</a>
          <h4 style="margin:0 0 4px; font-size:0.86rem; font-weight:700; line-height:1.35;">
            <a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a>
          </h4>
          <div class="wesper-meta-line">${escapeHtml(formatArticleDate(a.published_at || a.created_at))}</div>
        </div>
      </article>
    `).join('')}</div>`;
  }

  // 5. Dynamic Horizontal List Feed (Homepage Latest News & Category/Tag Archive)
  const listFeedEl = document.querySelector('[data-wesper-list-feed]');
  const emptyState = document.querySelector('[data-empty-state]');
  const categoryHeading = document.querySelector('[data-category-heading]');
  const categoryDescEl = document.querySelector('[data-category-description]');
  const paginationEl = document.querySelector('[data-pagination]');
  const loadMoreBtn = document.querySelector('[data-load-more-btn]');

  if (listFeedEl) {
    const params = new URLSearchParams(window.location.search);
    let activeCat = (params.get('cat') || 'all').toLowerCase();
    let activeTag = (params.get('tag') || '').toLowerCase();
    let activeQ = (params.get('q') || '').trim();
    let activePage = Math.max(1, parseInt(params.get('page') || '1', 10) || 1);
    const pageSize = 8;

    if (window.location.pathname.startsWith('/category/')) {
      const seg = window.location.pathname.replace('/category/', '').replace(/\/+$/, '').trim();
      if (seg) activeCat = decodeURIComponent(seg).toLowerCase();
    }
    if (window.location.pathname.startsWith('/tag/')) {
      const seg = window.location.pathname.replace('/tag/', '').replace(/\/+$/, '').trim();
      if (seg) activeTag = decodeURIComponent(seg).toLowerCase();
    }

    document.querySelectorAll('[data-search-input]').forEach((inp) => {
      if (activeQ) inp.value = activeQ;
    });

    async function loadFeed(append = false) {
      const query = new URLSearchParams();
      if (activeCat && activeCat !== 'all') query.set('cat', activeCat);
      if (activeTag) query.set('tag', activeTag);
      if (activeQ) query.set('q', activeQ);
      query.set('page', String(activePage));
      query.set('limit', String(pageSize));

      try {
        const { articles, totalPages, page } = await apiFetch(`/api/articles?${query.toString()}`);
        const html = articles.map(renderWesperListCardHtml).join('');
        listFeedEl.innerHTML = append ? (listFeedEl.innerHTML + html) : html;

        if (emptyState) {
          emptyState.style.display = !append && articles.length === 0 ? 'block' : 'none';
        }

        if (loadMoreBtn) {
          loadMoreBtn.style.display = page < totalPages ? 'inline-flex' : 'none';
        }

        if (paginationEl) {
          if (totalPages > 1) {
            let btns = '';
            for (let i = 1; i <= totalPages; i++) {
              btns += `<button type="button" class="wesper-page-circle ${i === page ? 'active' : ''}" data-page="${i}">${i}</button>`;
            }
            if (page < totalPages) {
              btns += `<button type="button" class="wesper-page-circle" data-page="${page + 1}" aria-label="Next page">&rsaquo;</button>`;
            }
            paginationEl.innerHTML = btns;
            paginationEl.querySelectorAll('[data-page]').forEach((btn) => {
              btn.addEventListener('click', () => {
                activePage = parseInt(btn.dataset.page, 10);
                loadFeed(false);
                listFeedEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
              });
            });
          } else {
            paginationEl.innerHTML = '';
          }
        }

        if (categoryHeading) {
          const matchedCat = cachedCategories.find((c) => c.slug === activeCat);
          if (activeQ) {
            categoryHeading.textContent = `Search: "${activeQ}"`;
          } else if (activeTag) {
            categoryHeading.textContent = `Tag: #${activeTag}`;
          } else if (matchedCat && activeCat !== 'all') {
            categoryHeading.textContent = matchedCat.name;
            if (categoryDescEl) categoryDescEl.textContent = matchedCat.description || '';
            document.title = `${matchedCat.name} — ReadMint`;
            const bcLabel = document.querySelector('[data-breadcrumb-current]');
            if (bcLabel) bcLabel.textContent = matchedCat.name;
          }
        }
      } catch (err) {
        console.error(err);
      }
    }

    if (loadMoreBtn) {
      loadMoreBtn.addEventListener('click', () => {
        activePage += 1;
        loadFeed(true);
      });
    }

    loadFeed(false);
  }

  // 6. Contact Form Submission
  const contactForm = document.querySelector('[data-contact-form]');
  if (contactForm) {
    const statusBox = contactForm.querySelector('[data-form-status]');
    contactForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      statusBox.className = 'form-status';
      try {
        const res = await apiFetch('/api/contact', {
          method: 'POST',
          body: JSON.stringify({
            name: contactForm.querySelector('#contact-name').value,
            email: contactForm.querySelector('#contact-email').value,
            subject: (contactForm.querySelector('#contact-subject') || {}).value || 'Website Enquiry',
            message: contactForm.querySelector('#contact-message').value,
            website: (contactForm.querySelector('#contact-website') || {}).value || ''
          })
        });
        statusBox.textContent = res.message;
        statusBox.className = 'form-status visible';
        contactForm.reset();
      } catch (err) {
        statusBox.textContent = err.message;
        statusBox.className = 'form-status error';
      }
    });
  }

  // 7. Newsletter Form
  document.querySelectorAll('[data-newsletter-form]').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const statusEl = form.querySelector('[data-form-status]');
      const emailInput = form.querySelector('input[type="email"]');
      if (!emailInput) return;
      try {
        const res = await apiFetch('/api/newsletter', {
          method: 'POST',
          body: JSON.stringify({ email: emailInput.value.trim() })
        });
        if (statusEl) {
          statusEl.textContent = res.message;
          statusEl.className = 'form-status visible';
        }
        form.reset();
      } catch (err) {
        if (statusEl) {
          statusEl.textContent = err.message;
          statusEl.className = 'form-status error';
        }
      }
    });
  });

  // 8. Route logged-in contributors directly to their dashboard from Write for Us CTAs
  if (currentUser) {
    const dest = currentUser.role === 'super_admin' ? '/admin.html' : '/dashboard.html';
    document.querySelectorAll('[data-contributor-cta]').forEach((el) => {
      el.setAttribute('href', dest);
      if (el.textContent.includes('Create Your Account') || el.textContent.includes('Join as a Contributor')) {
        el.textContent = 'Go to Contributor Dashboard';
      }
    });
    document.querySelectorAll('[data-contributor-login-cta]').forEach((el) => {
      el.setAttribute('href', dest);
    });
  }

  if (typeof window.initFaqAccordions === 'function') window.initFaqAccordions();
  if (typeof window.initScrollSpy === 'function') window.initScrollSpy();
});

window.initFaqAccordions = function initFaqAccordions() {
  document.querySelectorAll('[data-faq-accordion]').forEach((accordion) => {
    if (accordion.dataset.faqBound === '1') return;
    accordion.dataset.faqBound = '1';
    const items = Array.from(accordion.querySelectorAll('.faq-accordion-item'));
    items.forEach((item) => {
      const trigger = item.querySelector('.faq-accordion-trigger');
      const icon = item.querySelector('.faq-accordion-icon');
      if (!trigger) return;
      trigger.addEventListener('click', () => {
        const isOpen = item.classList.contains('open');
        items.forEach((other) => {
          other.classList.remove('open');
          const t = other.querySelector('.faq-accordion-trigger');
          const ic = other.querySelector('.faq-accordion-icon');
          if (t) t.setAttribute('aria-expanded', 'false');
          if (ic) ic.textContent = '+';
        });
        if (!isOpen) {
          item.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          if (icon) icon.innerHTML = '&minus;';
        }
      });
    });
  });
};

window.initScrollSpy = function initScrollSpy() {
  const tocLinks = Array.from(document.querySelectorAll('.toc-link[href^="#"]'));
  if (!tocLinks.length) return;
  const sections = tocLinks.map((link) => {
    const id = link.getAttribute('href').slice(1);
    const target = document.getElementById(id);
    return target ? { link, target } : null;
  }).filter(Boolean);
  if (!sections.length) return;
  function updateActive() {
    const scrollPos = window.scrollY + 170;
    let current = sections[0];
    for (const item of sections) {
      if (item.target.offsetTop <= scrollPos) current = item;
    }
    tocLinks.forEach((l) => l.classList.remove('active'));
    current.link.classList.add('active');
  }
  window.addEventListener('scroll', updateActive, { passive: true });
  updateActive();
};
