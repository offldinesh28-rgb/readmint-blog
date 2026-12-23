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

document.addEventListener('DOMContentLoaded', async () => {
  // 1. Mobile Navigation Toggle
  const menuToggle = document.querySelector('[data-menu-toggle]');
  const navContainer = document.querySelector('[data-nav-container]');
  if (menuToggle && navContainer) {
    menuToggle.addEventListener('click', () => {
      const isOpen = navContainer.classList.toggle('open');
      menuToggle.setAttribute('aria-expanded', String(isOpen));
    });
  }

  // 2. "More" Dropdown Toggle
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

  // 3. Sync Header Session State (Clean contributor / user menu — no admin links on public pages)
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

  // 4. Dynamic Blog Feed (Homepage & Category Page)
  const articlesGrid = document.querySelector('[data-articles-grid]');
  const filterPills = Array.from(document.querySelectorAll('[data-filter-category]'));
  const searchForms = Array.from(document.querySelectorAll('[data-search-form]'));
  const emptyState = document.querySelector('[data-empty-state]');
  const categoryHeading = document.querySelector('[data-category-heading]');

  if (articlesGrid) {
    const params = new URLSearchParams(window.location.search);
    let activeCat = (params.get('cat') || 'all').toLowerCase();
    let activeQ = (params.get('q') || '').trim();

    document.querySelectorAll('[data-search-input]').forEach((inp) => {
      if (activeQ) inp.value = activeQ;
    });

    async function loadAndRenderArticles() {
      const query = new URLSearchParams();
      if (activeCat && activeCat !== 'all') query.set('cat', activeCat);
      if (activeQ) query.set('q', activeQ);

      try {
        const { articles } = await apiFetch(`/api/articles?${query.toString()}`);
        articlesGrid.innerHTML = '';

        articles.forEach((a) => {
          const thumb = a.featured_image || 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=800&q=80';
          const dateStr = new Date(a.published_at || a.created_at).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric'
          });
          const card = document.createElement('article');
          card.className = 'article-card';
          card.innerHTML = `
            <a href="/blog/${encodeURIComponent(a.slug)}" class="article-card-thumb">
              <img src="${escapeHtml(thumb)}" alt="${escapeHtml(a.title)}" loading="lazy" />
              ${a.is_featured ? '<span class="article-badge-featured">Featured</span>' : ''}
            </a>
            <div class="article-card-body">
              <span class="article-cat-tag">${escapeHtml(a.category_name || a.category_slug)}</span>
              <h3 class="article-card-title">
                <a href="/blog/${encodeURIComponent(a.slug)}">${escapeHtml(a.title)}</a>
              </h3>
              <p class="article-card-excerpt">${escapeHtml(a.excerpt)}</p>
              <div class="article-card-meta">
                <span>By ${a.author_username ? `<a href="/author/${encodeURIComponent(a.author_username)}" style="color:var(--brand-blue); font-weight:600;">${escapeHtml(a.author_name)}</a>` : escapeHtml(a.author_name)}</span>
                <span>${dateStr} &middot; ${a.read_time_min || 5} min read</span>
              </div>
            </div>
          `;
          articlesGrid.appendChild(card);
        });

        if (emptyState) {
          emptyState.style.display = articles.length === 0 ? 'block' : 'none';
        }

        filterPills.forEach((pill) => {
          pill.classList.toggle('active', (pill.dataset.filterCategory || 'all').toLowerCase() === activeCat);
        });

        if (categoryHeading) {
          const activePill = filterPills.find(
            (p) => (p.dataset.filterCategory || '').toLowerCase() === activeCat
          );
          if (activeQ) {
            categoryHeading.textContent = `Search results for "${activeQ}"`;
          } else if (activePill && activeCat !== 'all') {
            categoryHeading.textContent = `${activePill.textContent} Articles`;
          } else if (window.location.pathname.includes('category.html')) {
            categoryHeading.textContent = 'All Articles';
          }
        }
      } catch (err) {
        console.error(err);
      }
    }

    filterPills.forEach((pill) => {
      pill.addEventListener('click', () => {
        activeCat = (pill.dataset.filterCategory || 'all').toLowerCase();
        loadAndRenderArticles();
      });
    });

    searchForms.forEach((form) => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = form.querySelector('[data-search-input]');
        activeQ = input ? input.value.trim() : '';
        loadAndRenderArticles();
        const sec = document.getElementById('featured-articles');
        if (sec) sec.scrollIntoView({ behavior: 'smooth' });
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
            message: contactForm.querySelector('#contact-message').value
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

  // 6. Newsletter Form
  document.querySelectorAll('[data-newsletter-form]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const statusEl = form.querySelector('[data-form-status]');
      if (statusEl) {
        statusEl.textContent = 'Thank you for subscribing to our weekly editorial digest.';
        statusEl.className = 'form-status visible';
      }
      form.reset();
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

