/**
 * ReadMint — Production Frontend Client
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
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function renderArticleCardHtml(a) {
  const thumb = a.featured_image || 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=800&q=80';
  const dateStr = formatArticleDate(a.published_at || a.created_at);
  const authorHtml = a.author_username
    ? `<a href="/author/${encodeURIComponent(a.author_username)}/" style="color:var(--brand-blue); font-weight:600;">${escapeHtml(a.author_name)}</a>`
    : escapeHtml(a.author_name);
  return `
    <article class="article-card">
      <a href="/blog/${encodeURIComponent(a.slug)}/" class="article-card-thumb">
        <img src="${escapeHtml(thumb)}" alt="${escapeHtml(a.image_alt || a.title)}" loading="lazy" />
        ${a.is_featured ? '<span class="article-badge-featured">Featured</span>' : ''}
      </a>
      <div class="article-card-body">
        <a href="/category/${encodeURIComponent(a.category_slug)}/" class="article-cat-tag">${escapeHtml(a.category_name || a.category_slug)}</a>
        <h3 class="article-card-title">
          <a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a>
        </h3>
        <p class="article-card-excerpt">${escapeHtml(a.excerpt)}</p>
        <div class="article-card-meta">
          <span>By ${authorHtml}</span>
          <span>${dateStr} &middot; ${a.read_time_min || 5} min read</span>
        </div>
        <a href="/blog/${encodeURIComponent(a.slug)}/" style="display:inline-block; margin-top:10px; font-size:0.84rem; font-weight:700; color:var(--brand-blue);">Read More &rarr;</a>
      </div>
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
  if (drawerBackdrop) {
    drawerBackdrop.addEventListener('click', () => setDrawer(false));
  }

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

  // 2. "More" / Mega Menu Dropdown Toggle
  const dropdown = document.querySelector('[data-dropdown]');
  const dropdownBtn = document.querySelector('[data-dropdown-btn]');
  if (dropdown && dropdownBtn) {
    dropdownBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = dropdown.classList.toggle('open');
      dropdownBtn.setAttribute('aria-expanded', String(isOpen));
    });
    document.addEventListener('click', () => {
      dropdown.classList.remove('open');
      dropdownBtn.setAttribute('aria-expanded', 'false');
    });
  }

  // 3. Sync Header Session State
  let currentUser = null;
  try {
    const me = await apiFetch('/api/auth/me');
    if (me.authenticated) {
      currentUser = me.user;
    }
  } catch {
    currentUser = null;
  }

  const headerActions = document.querySelector('.header-actions');
  if (headerActions && currentUser) {
    const signInLink = headerActions.querySelector('.signin-link');
    if (signInLink) {
      const wrapper = document.createElement('div');
      wrapper.style.display = 'inline-flex';
      wrapper.style.alignItems = 'center';
      wrapper.style.gap = '8px';

      const dashLink = document.createElement('a');
      dashLink.href = currentUser.role === 'super_admin' ? '/admin.html' : '/dashboard.html';
      dashLink.className = 'user-pill';
      dashLink.textContent = currentUser.full_name;

      const logoutBtn = document.createElement('button');
      logoutBtn.type = 'button';
      logoutBtn.className = 'signin-link';
      logoutBtn.style.border = 'none';
      logoutBtn.style.background = 'none';
      logoutBtn.style.cursor = 'pointer';
      logoutBtn.textContent = 'Sign out';
      logoutBtn.addEventListener('click', async () => {
        await apiFetch('/api/auth/logout', { method: 'POST' });
        window.location.href = '/index.html';
      });

      wrapper.appendChild(dashLink);
      wrapper.appendChild(logoutBtn);
      signInLink.replaceWith(wrapper);
    }
  }

  // 3b. Populate Mega Menu, Side Drawer, and Global Sidebar Widgets (if present)
  const needsCats = document.querySelector('[data-mega-cats], [data-sidebar-categories], [data-drawer-categories]');
  const needsPosts = document.querySelector('[data-mega-posts], [data-sidebar-recent], [data-sidebar-popular], [data-drawer-recent-posts], [data-featured-magazine], [data-category-sections]');

  let cachedCategories = [];
  let cachedRecent = [];
  let cachedPopular = [];

  if (needsCats) {
    try {
      const catRes = await apiFetch('/api/categories');
      cachedCategories = catRes.categories || [];
    } catch {}
  }

  if (needsPosts) {
    try {
      const [recRes, popRes] = await Promise.all([
        apiFetch('/api/articles?sort=recent&limit=24'),
        apiFetch('/api/articles?sort=popular&limit=6')
      ]);
      cachedRecent = recRes.articles || [];
      cachedPopular = popRes.articles || [];
    } catch {}
  }

  // Populate Mega Menu
  const megaCatsEl = document.querySelector('[data-mega-cats]');
  const megaPostsEl = document.querySelector('[data-mega-posts]');
  if (megaCatsEl && cachedCategories.length) {
    megaCatsEl.innerHTML = cachedCategories.map((c, idx) => `
      <li><a href="/category/${encodeURIComponent(c.slug)}/" data-mega-cat-link="${escapeHtml(c.slug)}" class="${idx === 0 ? 'active' : ''}">
        <span>${escapeHtml(c.name)}</span>
        <span style="font-size:0.75rem; color:var(--ink-muted);">${c.article_count || 0}</span>
      </a></li>
    `).join('');

    function renderMegaPosts(catSlug) {
      if (!megaPostsEl) return;
      const list = catSlug
        ? cachedRecent.filter((a) => a.category_slug === catSlug).slice(0, 4)
        : cachedRecent.slice(0, 4);
      const display = list.length ? list : cachedRecent.slice(0, 4);
      if (!display.length) {
        megaPostsEl.innerHTML = '<p style="grid-column:1/-1; color:var(--ink-muted); font-size:0.9rem;">No published articles yet. <a href="/write-for-us.html" style="color:var(--brand-blue); text-decoration:underline;">Submit the first story</a>.</p>';
        return;
      }
      megaPostsEl.innerHTML = display.map((a) => {
        const thumb = a.featured_image || 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=600&q=80';
        return `
          <article class="mega-post-card">
            <a href="/blog/${encodeURIComponent(a.slug)}/" class="mega-post-thumb">
              <img src="${escapeHtml(thumb)}" alt="${escapeHtml(a.image_alt || a.title)}" loading="lazy" />
            </a>
            <span class="mega-post-cat">${escapeHtml(a.category_name || a.category_slug)}</span>
            <h4 class="mega-post-title"><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></h4>
            <div class="mega-post-meta">By ${escapeHtml(a.author_name)} &middot; ${formatArticleDate(a.published_at || a.created_at)}</div>
          </article>
        `;
      }).join('');
    }
    renderMegaPosts('');
    megaCatsEl.querySelectorAll('[data-mega-cat-link]').forEach((link) => {
      link.addEventListener('mouseenter', () => {
        megaCatsEl.querySelectorAll('a').forEach((a) => a.classList.remove('active'));
        link.classList.add('active');
        renderMegaPosts(link.dataset.megaCatLink);
      });
    });
  }

  // Populate Side Drawer Recent Posts & Categories
  const drawerPostsEl = document.querySelector('[data-drawer-recent-posts]');
  if (drawerPostsEl) {
    drawerPostsEl.innerHTML = cachedRecent.length
      ? cachedRecent.slice(0, 4).map((a) => {
          const thumb = a.featured_image || 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=300&q=80';
          return `
            <div class="sidebar-post-item">
              <a href="/blog/${encodeURIComponent(a.slug)}/" class="sidebar-post-thumb">
                <img src="${escapeHtml(thumb)}" alt="${escapeHtml(a.title)}" loading="lazy" />
              </a>
              <div>
                <span class="mega-post-cat">${escapeHtml(a.category_name || a.category_slug)}</span>
                <div class="sidebar-post-title"><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></div>
                <div class="mega-post-meta">${formatArticleDate(a.published_at || a.created_at)}</div>
              </div>
            </div>
          `;
        }).join('')
      : '<p style="font-size:0.86rem; color:var(--ink-muted);">No published posts yet.</p>';
  }

  // Populate Sidebar Widgets (Popular, Recent, Categories)
  function renderSidebarPostList(container, items) {
    if (!container) return;
    container.innerHTML = items.length
      ? items.slice(0, 5).map((a) => {
          const thumb = a.featured_image || 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=300&q=80';
          return `
            <div class="sidebar-post-item">
              <a href="/blog/${encodeURIComponent(a.slug)}/" class="sidebar-post-thumb">
                <img src="${escapeHtml(thumb)}" alt="${escapeHtml(a.image_alt || a.title)}" loading="lazy" />
              </a>
              <div>
                <span class="mega-post-cat">${escapeHtml(a.category_name || a.category_slug)}</span>
                <div class="sidebar-post-title"><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></div>
                <div class="mega-post-meta">${formatArticleDate(a.published_at || a.created_at)}</div>
              </div>
            </div>
          `;
        }).join('')
      : '<p style="font-size:0.88rem; color:var(--ink-muted); margin:0;">No published articles yet.</p>';
  }

  document.querySelectorAll('[data-sidebar-popular]').forEach((el) => renderSidebarPostList(el, cachedPopular));
  document.querySelectorAll('[data-sidebar-recent]').forEach((el) => renderSidebarPostList(el, cachedRecent));
  document.querySelectorAll('[data-sidebar-categories]').forEach((el) => {
    el.innerHTML = cachedCategories.map((c) => `
      <li>
        <a href="/category/${encodeURIComponent(c.slug)}/" class="sidebar-cat-link">
          <span>${escapeHtml(c.name)}</span>
          <span class="sidebar-cat-count">${c.article_count || 0}</span>
        </a>
      </li>
    `).join('');
  });

  // Homepage Featured Magazine Grid & Category Sections
  const featuredMagEl = document.querySelector('[data-featured-magazine]');
  if (featuredMagEl) {
    if (cachedRecent.length > 0) {
      const lead = cachedRecent[0];
      const supporting = cachedRecent.slice(1, 4);
      const leadThumb = lead.featured_image || 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=1000&q=80';
      featuredMagEl.innerHTML = `
        <div class="featured-magazine-grid">
          <article class="featured-lead-card">
            <a href="/blog/${encodeURIComponent(lead.slug)}/" class="featured-lead-thumb">
              <img src="${escapeHtml(leadThumb)}" alt="${escapeHtml(lead.image_alt || lead.title)}" loading="eager" />
            </a>
            <div class="featured-lead-body">
              <a href="/category/${encodeURIComponent(lead.category_slug)}/" class="article-cat-tag">${escapeHtml(lead.category_name || lead.category_slug)}</a>
              <h2 class="featured-lead-title"><a href="/blog/${encodeURIComponent(lead.slug)}/">${escapeHtml(lead.title)}</a></h2>
              <p class="article-card-excerpt">${escapeHtml(lead.excerpt)}</p>
              <div class="article-card-meta">
                <span>By ${lead.author_username ? `<a href="/author/${encodeURIComponent(lead.author_username)}/" style="color:var(--brand-blue); font-weight:600;">${escapeHtml(lead.author_name)}</a>` : escapeHtml(lead.author_name)}</span>
                <span>${formatArticleDate(lead.published_at || lead.created_at)} &middot; ${lead.read_time_min || 5} min read</span>
              </div>
            </div>
          </article>
          <div class="featured-stack">
            ${supporting.length ? supporting.map((a) => {
              const t = a.featured_image || 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=600&q=80';
              return `
                <article class="featured-mini-card">
                  <a href="/blog/${encodeURIComponent(a.slug)}/" class="featured-mini-thumb">
                    <img src="${escapeHtml(t)}" alt="${escapeHtml(a.image_alt || a.title)}" loading="eager" />
                  </a>
                  <div>
                    <a href="/category/${encodeURIComponent(a.category_slug)}/" class="article-cat-tag">${escapeHtml(a.category_name || a.category_slug)}</a>
                    <h3 class="featured-mini-title"><a href="/blog/${encodeURIComponent(a.slug)}/">${escapeHtml(a.title)}</a></h3>
                    <div class="mega-post-meta">By ${escapeHtml(a.author_name)} &middot; ${formatArticleDate(a.published_at || a.created_at)}</div>
                  </div>
                </article>
              `;
            }).join('') : `
              <div class="sidebar-widget" style="height:100%; display:flex; flex-direction:column; justify-content:center;">
                <span class="eyebrow">Write for ReadMint</span>
                <h3 style="margin:0 0 8px;">Share Your Industry Insights</h3>
                <p style="margin:0 0 16px; color:var(--ink-secondary); font-size:0.94rem;">Contribute original guides across Technology, AI, Business, Marketing, Education, and more.</p>
                <a href="/write-for-us.html" class="btn btn-primary btn-sm" style="align-self:flex-start;">Become a Contributor</a>
              </div>
            `}
          </div>
        </div>
      `;
    } else {
      featuredMagEl.innerHTML = `
        <div class="sidebar-widget" style="text-align:center; padding:40px 24px;">
          <span class="eyebrow">Fresh Reads. New Perspectives.</span>
          <h2 style="margin:0 0 10px;">Welcome to ReadMint</h2>
          <p style="max-width:600px; margin:0 auto 18px; color:var(--ink-secondary);">
            Our editorial platform covers Technology, Artificial Intelligence, Software &amp; Development, Digital Marketing, Business, Education, and Gaming. Publish your first article from the Contributor or Super Admin dashboard.
          </p>
          <div style="display:flex; justify-content:center; gap:12px; flex-wrap:wrap;">
            <a href="/write-for-us.html" class="btn btn-primary">Write for Us</a>
            <a href="/login/" class="btn btn-outline">Contributor Sign In</a>
          </div>
        </div>
      `;
    }
  }

  const catSectionsEl = document.querySelector('[data-category-sections]');
  if (catSectionsEl && cachedCategories.length) {
    const activeCats = cachedCategories.filter((c) => (c.article_count || 0) > 0);
    if (activeCats.length) {
      catSectionsEl.innerHTML = activeCats.slice(0, 6).map((c) => {
        const catPosts = cachedRecent.filter((a) => a.category_slug === c.slug).slice(0, 3);
        if (!catPosts.length) return '';
        return `
          <section class="category-block">
            <div class="section-header">
              <h2 class="section-title" style="font-size:1.35rem;">${escapeHtml(c.name)}</h2>
              <a href="/category/${encodeURIComponent(c.slug)}/" class="section-link">More in ${escapeHtml(c.name)} &rarr;</a>
            </div>
            <div class="articles-grid" style="grid-template-columns:repeat(auto-fill, minmax(260px, 1fr));">
              ${catPosts.map(renderArticleCardHtml).join('')}
            </div>
          </section>
        `;
      }).join('');
    }
  }

  // 4. Dynamic Blog Feed (Homepage & Category / Tag Archive Page with Pagination)
  const articlesGrid = document.querySelector('[data-articles-grid]');
  const filterPills = Array.from(document.querySelectorAll('[data-filter-category]'));
  const searchForms = Array.from(document.querySelectorAll('[data-search-form]'));
  const emptyState = document.querySelector('[data-empty-state]');
  const categoryHeading = document.querySelector('[data-category-heading]');
  const categoryDescEl = document.querySelector('[data-category-description]');
  const paginationEl = document.querySelector('[data-pagination]');

  if (articlesGrid) {
    const params = new URLSearchParams(window.location.search);
    let activeCat = (params.get('cat') || 'all').toLowerCase();
    let activeTag = (params.get('tag') || '').toLowerCase();
    let activeQ = (params.get('q') || '').trim();
    let activePage = Math.max(1, parseInt(params.get('page') || '1', 10) || 1);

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

    async function loadAndRenderArticles() {
      const query = new URLSearchParams();
      if (activeCat && activeCat !== 'all') query.set('cat', activeCat);
      if (activeTag) query.set('tag', activeTag);
      if (activeQ) query.set('q', activeQ);
      query.set('page', String(activePage));
      query.set('limit', '9');

      try {
        const { articles, totalPages, page } = await apiFetch(`/api/articles?${query.toString()}`);
        articlesGrid.innerHTML = articles.map(renderArticleCardHtml).join('');

        if (emptyState) {
          emptyState.style.display = articles.length === 0 ? 'block' : 'none';
        }

        if (paginationEl) {
          if (totalPages > 1) {
            let btns = `<button type="button" class="page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>&larr; Prev</button>`;
            for (let i = 1; i <= totalPages; i++) {
              btns += `<button type="button" class="page-btn ${i === page ? 'active' : ''}" data-page="${i}">${i}</button>`;
            }
            btns += `<button type="button" class="page-btn" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>Next &rarr;</button>`;
            paginationEl.innerHTML = btns;
            paginationEl.querySelectorAll('[data-page]').forEach((btn) => {
              btn.addEventListener('click', () => {
                const nextP = parseInt(btn.dataset.page, 10);
                if (nextP >= 1 && nextP <= totalPages) {
                  activePage = nextP;
                  loadAndRenderArticles();
                  articlesGrid.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
              });
            });
          } else {
            paginationEl.innerHTML = '';
          }
        }

        filterPills.forEach((pill) => {
          pill.classList.toggle('active', (pill.dataset.filterCategory || 'all').toLowerCase() === activeCat);
        });

        if (categoryHeading) {
          const matchedCat = cachedCategories.find((c) => c.slug === activeCat);
          const activePill = filterPills.find(
            (p) => (p.dataset.filterCategory || '').toLowerCase() === activeCat
          );
          if (activeQ) {
            categoryHeading.textContent = `Search results for "${activeQ}"`;
          } else if (activeTag) {
            categoryHeading.textContent = `Tag: #${activeTag}`;
          } else if (matchedCat && activeCat !== 'all') {
            categoryHeading.textContent = matchedCat.name;
            if (categoryDescEl) categoryDescEl.textContent = matchedCat.description || '';
            document.title = `${matchedCat.name} — ReadMint`;
          } else if (activePill && activeCat !== 'all') {
            categoryHeading.textContent = `${activePill.textContent} Articles`;
          } else if (window.location.pathname.includes('category.html') || window.location.pathname.startsWith('/blog')) {
            categoryHeading.textContent = 'All Published Articles';
          }
        }
      } catch (err) {
        console.error(err);
      }
    }

    filterPills.forEach((pill) => {
      pill.addEventListener('click', () => {
        activeCat = (pill.dataset.filterCategory || 'all').toLowerCase();
        activeTag = '';
        activePage = 1;
        loadAndRenderArticles();
      });
    });

    searchForms.forEach((form) => {
      form.addEventListener('submit', (e) => {
        if (window.location.pathname === '/' || window.location.pathname === '/index.html' || window.location.pathname.includes('category.html') || window.location.pathname.startsWith('/blog')) {
          e.preventDefault();
          const input = form.querySelector('[data-search-input]');
          activeQ = input ? input.value.trim() : '';
          activePage = 1;
          loadAndRenderArticles();
          const sec = document.getElementById('featured-articles') || articlesGrid;
          if (sec) sec.scrollIntoView({ behavior: 'smooth' });
        }
      });
    });

    loadAndRenderArticles();
  }

  // 5. Contact Form Submission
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
            subject: contactForm.querySelector('#contact-subject').value,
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

  // 6. Newsletter Form (Real Backend Persistence)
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

  // 7. Route logged-in contributors directly to their dashboard from Write for Us CTAs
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

  // 8. Initialize FAQ Accordions & On-This-Page ScrollSpy
  if (typeof window.initFaqAccordions === 'function') {
    window.initFaqAccordions();
  }
  if (typeof window.initScrollSpy === 'function') {
    window.initScrollSpy();
  }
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

  const sections = tocLinks
    .map((link) => {
      const id = link.getAttribute('href').slice(1);
      const target = document.getElementById(id);
      return target ? { link, target } : null;
    })
    .filter(Boolean);

  if (!sections.length) return;

  function updateActive() {
    const scrollPos = window.scrollY + 170;
    let current = sections[0];
    for (const item of sections) {
      if (item.target.offsetTop <= scrollPos) {
        current = item;
      }
    }
    tocLinks.forEach((l) => l.classList.remove('active'));
    current.link.classList.add('active');
  }

  window.addEventListener('scroll', updateActive, { passive: true });
  updateActive();
};
