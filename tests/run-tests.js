const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { startServer, db, env } = require('../server');

async function req(baseUrl, pathStr, options = {}) {
  const res = await fetch(`${baseUrl}${pathStr}`, {
    redirect: 'manual',
    ...options
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text, json };
}

async function runTests() {
  const port = 18080;
  const baseUrl = `http://localhost:${port}`;
  const server = startServer(port);
  let createdArticleId = null;

  try {
    // 1. Public pages & no dummy/dev strings
    for (const p of ['/', '/category.html', '/write-for-us.html', '/contact.html', '/about.html', '/sitemap.xml']) {
      const r = await req(baseUrl, p);
      assert.strictEqual(r.status, 200, `${p} should return 200`);
      assert.ok(!r.text.includes('Quick Role Access Check'), `${p} must not contain dev role-check text`);
      assert.ok(!r.text.includes('Super Admin Dashboard'), `${p} must not contain Super Admin Dashboard text`);
    }

    // 2. Unauthenticated /admin.html must redirect
    const unauthAdmin = await req(baseUrl, '/admin.html');
    assert.strictEqual(unauthAdmin.status, 302, 'Unauthenticated /admin.html must redirect');

    // 3. Initial Contributor Account Login + blocked from admin
    const contribLogin = await req(baseUrl, '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: env.CONTRIBUTOR_EMAIL, password: env.CONTRIBUTOR_PASSWORD })
    });
    assert.strictEqual(contribLogin.status, 200, 'Initial contributor login must succeed');
    const contribCookie = contribLogin.headers.get('set-cookie').split(';')[0];

    const contribAdminPage = await req(baseUrl, '/admin.html', { headers: { Cookie: contribCookie } });
    assert.strictEqual(contribAdminPage.status, 302, 'Contributor must be redirected away from /admin.html');
    const contribAdminApi = await req(baseUrl, '/api/admin/overview', { headers: { Cookie: contribCookie } });
    assert.strictEqual(contribAdminApi.status, 403, 'Contributor must get 403 on /api/admin/*');

    // 4. Contributor submits 800+ word article with external URL -> rel="nofollow" enforced
    const targetExtUrl = 'https://verified-partner.example/article';
    const longBody = `<p>${'word '.repeat(810)}Visit <a href="${targetExtUrl}" rel="dofollow">partner</a>.</p>`;
    const subRes = await req(baseUrl, '/api/contributor/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: contribCookie },
      body: JSON.stringify({
        title: 'Production Architecture Verification Test',
        category_slug: 'technology',
        excerpt: 'Testing end-to-end submission and DoFollow URL approval.',
        content_html: longBody,
        faqs: [
          { question: 'Q1?', answer: 'A1.' },
          { question: 'Q2?', answer: 'A2.' },
          { question: 'Q3?', answer: 'A3.' }
        ],
        meta_title: 'Production Architecture Verification Test',
        meta_description: 'Testing end-to-end submission, daily filtering, category management, and DoFollow URL approval.',
        original_confirmed: true,
        action: 'submit'
      })
    });
    assert.strictEqual(subRes.status, 201, 'Contributor submission should succeed');
    createdArticleId = subRes.json.articleId;

    const myArts = await req(baseUrl, '/api/contributor/articles', { headers: { Cookie: contribCookie } });
    const createdArt = myArts.json.articles.find((a) => a.id === createdArticleId);
    assert.ok(createdArt.content_html.includes('rel="nofollow noopener noreferrer"'), 'Server must enforce rel=nofollow');

    // 5. Super Admin login + overview + DoFollow by URL + Category CRUD
    const adminLogin = await req(baseUrl, '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: env.SUPER_ADMIN_EMAIL, password: env.SUPER_ADMIN_PASSWORD })
    });
    assert.strictEqual(adminLogin.status, 200, 'Super Admin login should succeed');
    const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];

    const adminPage = await req(baseUrl, '/admin.html', { headers: { Cookie: adminCookie } });
    assert.strictEqual(adminPage.status, 200, 'Super Admin must access /admin.html');

    // Non-existent URL -> 404
    const dfMiss = await req(baseUrl, '/api/admin/dofollow-by-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ url: 'https://does-not-exist.example/nope' })
    });
    assert.strictEqual(dfMiss.status, 404, 'Missing URL must return 404');

    // Exact URL -> 200 and removes nofollow
    const dfHit = await req(baseUrl, '/api/admin/dofollow-by-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ url: targetExtUrl })
    });
    assert.strictEqual(dfHit.status, 200, 'Exact URL DoFollow approval must succeed');

    const pubRes = await req(baseUrl, `/api/admin/articles/${createdArticleId}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ status: 'published' })
    });
    assert.strictEqual(pubRes.status, 200, 'Super Admin can publish article');

    const liveArt = await req(baseUrl, `/api/articles/${encodeURIComponent(createdArt.slug)}`);
    assert.strictEqual(liveArt.status, 200);
    assert.ok(!liveArt.json.article.content_html.includes('nofollow'), 'Approved DoFollow URL must not have nofollow');

    // Category add -> edit -> delete unused
    const catAdd = await req(baseUrl, '/api/admin/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: 'Temp Test Category', description: 'Temp desc' })
    });
    assert.strictEqual(catAdd.status, 201);
    const overview = await req(baseUrl, '/api/admin/overview', { headers: { Cookie: adminCookie } });
    const tempCat = overview.json.categories.find((c) => c.slug === 'temp-test-category');
    assert.ok(tempCat, 'New category should exist');

    const catEdit = await req(baseUrl, `/api/admin/categories/${tempCat.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: 'Temp Edited', description: 'Updated' })
    });
    assert.strictEqual(catEdit.status, 200);

    const catDel = await req(baseUrl, `/api/admin/categories/${tempCat.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie }
    });
    assert.strictEqual(catDel.status, 200);

    console.log('ALL FINAL CLEANUP & DASHBOARD TESTS PASSED!');
  } finally {
    // Clean up test article so DB remains 100% free of dummy/test content
    if (createdArticleId) {
      db.prepare('DELETE FROM articles WHERE id = ?').run(createdArticleId);
    }
    server.close();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
