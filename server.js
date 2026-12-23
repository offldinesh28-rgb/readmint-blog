const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { loadEnv, ROOT_DIR } = require('./lib/env');
const { initDatabase } = require('./lib/db');
const {
  hashPassword,
  verifyPassword,
  hashToken,
  generateSessionToken,
  generateOtp,
  sanitizeArticleHtml,
  slugify
} = require('./lib/security');
const { sendMail } = require('./lib/mailer');

const env = loadEnv();
const db = initDatabase(env);

const UPLOADS_DIR = process.env.VERCEL
  ? path.join('/tmp', 'readmint-uploads')
  : path.join(ROOT_DIR, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml'
};

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    cookies[key] = val;
  }
  return cookies;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

function readJsonBody(req, maxBytes = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        return reject(new Error('PAYLOAD_TOO_LARGE'));
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function getAuthenticatedUser(req) {
  const cookies = parseCookies(req);
  const rawToken = cookies.d24h_session;
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const now = Math.floor(Date.now() / 1000);
  const row = db.prepare(`
    SELECT u.id, u.full_name, u.username, u.email, u.role, u.email_verified, u.status, u.bio, u.avatar_url, u.created_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).get(tokenHash, now);

  if (!row || row.status !== 'active') return null;
  return row;
}

function createSessionCookie(userId) {
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const ttlSeconds = 60 * 60 * 24 * 7; // 7 days
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;

  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash,
    userId,
    expiresAt
  );

  return `d24h_session=${encodeURIComponent(rawToken)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${ttlSeconds}`;
}

function clearSessionCookie(req) {
  const cookies = parseCookies(req);
  if (cookies.d24h_session) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(cookies.d24h_session));
  }
  return 'd24h_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
}

function isSuperAdmin(user) {
  return Boolean(user && user.role === 'super_admin' && user.email.toLowerCase() === env.SUPER_ADMIN_EMAIL);
}

async function issueOtpForUser(user, purpose) {
  const otp = generateOtp();
  const otpHash = hashToken(otp);
  const expiresAt = Math.floor(Date.now() / 1000) + 15 * 60; // 15 minutes

  db.prepare('UPDATE email_otps SET used = 1 WHERE user_id = ? AND purpose = ? AND used = 0').run(user.id, purpose);
  db.prepare(
    'INSERT INTO email_otps (user_id, email, otp_hash, purpose, expires_at) VALUES (?, ?, ?, ?, ?)'
  ).run(user.id, user.email, otpHash, purpose, expiresAt);

  const subject =
    purpose === 'verify_email'
      ? 'Verify your ReadMint email address'
      : 'Reset your ReadMint password';

  const text = `Hello ${user.full_name},\n\nYour ReadMint verification code is: ${otp}\n\nThis code expires in 15 minutes.\n`;
  const html = `<p>Hello ${user.full_name},</p><p>Your ReadMint verification code is:</p><h2 style="letter-spacing:4px;">${otp}</h2><p>This code expires in 15 minutes.</p>`;

  const delivery = await sendMail(env, { to: user.email, subject, text, html });
  return { otp, delivery };
}

function uniqueSlug(baseText, excludeId = null) {
  const base = slugify(baseText);
  let candidate = base;
  let counter = 2;
  while (true) {
    const existing = excludeId
      ? db.prepare('SELECT id FROM articles WHERE slug = ? AND id != ?').get(candidate, excludeId)
      : db.prepare('SELECT id FROM articles WHERE slug = ?').get(candidate);
    if (!existing) return candidate;
    candidate = `${base}-${counter++}`;
  }
}

function estimateReadTime(html) {
  const words = String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

function recordHistory(articleId, actorId, actorRole, action, notes = '') {
  db.prepare(
    'INSERT INTO article_history (article_id, actor_id, actor_role, action, notes) VALUES (?, ?, ?, ?, ?)'
  ).run(articleId, actorId, actorRole, action, notes);
}

function serveStaticFile(res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h1>404 — Page Not Found</h1><p><a href="/">Return to ReadMint</a></p>');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(filePath).pipe(res);
}

async function handleRequest(req, res) {
  const reqUrl = new URL(req.url, env.BASE_URL);
  const pathname = decodeURIComponent(reqUrl.pathname);
  const method = req.method.toUpperCase();
  const user = getAuthenticatedUser(req);

  // =========================================================================
  // 1. Strict Server-Side Page Guards
  // =========================================================================
  if (method === 'GET' && pathname === '/admin.html') {
    if (!user) {
      return redirect(res, '/sign-in.html?redirect=/admin.html');
    }
    if (!isSuperAdmin(user)) {
      return redirect(res, '/dashboard.html?error=access_denied');
    }
    return serveStaticFile(res, path.join(ROOT_DIR, 'admin.html'));
  }

  if (method === 'GET' && pathname === '/dashboard.html') {
    if (!user) {
      return redirect(res, '/sign-in.html?redirect=/dashboard.html');
    }
    if (!user.email_verified) {
      return redirect(res, `/sign-in.html?verify=1&email=${encodeURIComponent(user.email)}`);
    }
    return serveStaticFile(res, path.join(ROOT_DIR, 'dashboard.html'));
  }

  if (method === 'GET' && pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Dynamic XML Sitemap
  if (method === 'GET' && pathname === '/sitemap.xml') {
    const published = db.prepare("SELECT slug, updated_at FROM articles WHERE status = 'published' ORDER BY published_at DESC").all();
    const staticPages = ['/', '/category.html', '/write-for-us.html', '/about.html', '/contact.html', '/privacy-policy.html', '/terms.html'];
    const urls = [
      ...staticPages.map((p) => `<url><loc>${env.BASE_URL}${p}</loc><changefreq>weekly</changefreq><priority>${p === '/' ? '1.0' : '0.8'}</priority></url>`),
      ...published.map((a) => `<url><loc>${env.BASE_URL}/blog/${encodeURIComponent(a.slug)}</loc><lastmod>${(a.updated_at || '').slice(0, 10)}</lastmod><changefreq>monthly</changefreq><priority>0.9</priority></url>`)
    ];
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
    res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`);
    return;
  }

  // =========================================================================
  // 2. Authentication APIs
  // =========================================================================
  if (method === 'GET' && pathname === '/api/auth/me') {
    if (!user) return sendJson(res, 200, { authenticated: false, user: null });
    return sendJson(res, 200, {
      authenticated: true,
      user: {
        id: user.id,
        full_name: user.full_name,
        username: user.username || slugify(user.full_name || user.email.split('@')[0]),
        email: user.email,
        role: isSuperAdmin(user) ? 'super_admin' : 'contributor',
        email_verified: Boolean(user.email_verified),
        bio: user.bio,
        avatar_url: user.avatar_url || '',
        created_at: user.created_at
      }
    });
  }

  if (method === 'POST' && pathname === '/api/auth/register') {
    const body = await readJsonBody(req);
    const fullName = String(body.full_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (fullName.length < 2) {
      return sendJson(res, 400, { error: 'Please enter your full name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { error: 'Please enter a valid email address.' });
    }
    if (password.length < 8) {
      return sendJson(res, 400, { error: 'Password must be at least 8 characters long.' });
    }
    if (email === env.SUPER_ADMIN_EMAIL) {
      return sendJson(res, 403, { error: 'This email address is reserved.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return sendJson(res, 409, { error: 'An account with this email already exists. Please sign in.' });
    }

    const resInsert = db.prepare(
      `INSERT INTO users (full_name, email, password_hash, role, email_verified, status)
       VALUES (?, ?, ?, 'contributor', 0, 'active')`
    ).run(fullName, email, hashPassword(password));

    const newUser = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(resInsert.lastInsertRowid));
    const { otp, delivery } = await issueOtpForUser(newUser, 'verify_email');

    return sendJson(res, 201, {
      message: delivery.delivered === 'smtp'
        ? 'Account created! Please check your email for the 6-digit verification code.'
        : `Account created! (SMTP not configured — local verification code: ${otp})`,
      email: newUser.email,
      requiresVerification: true,
      mailMode: delivery.delivered
    });
  }

  if (method === 'POST' && pathname === '/api/auth/verify-otp') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const otp = String(body.otp || '').trim();

    const targetUser = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!targetUser) {
      return sendJson(res, 404, { error: 'Account not found.' });
    }

    const now = Math.floor(Date.now() / 1000);
    const otpRow = db.prepare(`
      SELECT * FROM email_otps
      WHERE user_id = ? AND purpose = 'verify_email' AND used = 0 AND expires_at > ?
      ORDER BY id DESC LIMIT 1
    `).get(targetUser.id, now);

    if (!otpRow || otpRow.otp_hash !== hashToken(otp)) {
      return sendJson(res, 400, { error: 'Invalid or expired verification code.' });
    }

    db.prepare('UPDATE email_otps SET used = 1 WHERE id = ?').run(otpRow.id);
    db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(targetUser.id);

    const cookie = createSessionCookie(targetUser.id);
    return sendJson(
      res,
      200,
      {
        message: 'Email verified successfully!',
        redirectTo: '/dashboard.html'
      },
      { 'Set-Cookie': cookie }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/resend-otp') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const targetUser = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!targetUser) {
      return sendJson(res, 404, { error: 'Account not found.' });
    }
    if (targetUser.email_verified) {
      return sendJson(res, 400, { error: 'This email is already verified. Please sign in.' });
    }

    const { otp, delivery } = await issueOtpForUser(targetUser, 'verify_email');
    return sendJson(res, 200, {
      message: delivery.delivered === 'smtp'
        ? 'A new verification code has been sent to your email.'
        : `New verification code (SMTP not configured — local code: ${otp})`,
      mailMode: delivery.delivered
    });
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    const targetUser = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!targetUser || !verifyPassword(password, targetUser.password_hash)) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }
    if (targetUser.status !== 'active') {
      return sendJson(res, 403, { error: 'Your account has been suspended. Please contact support.' });
    }
    if (!targetUser.email_verified) {
      return sendJson(res, 403, {
        error: 'Please verify your email address before accessing your contributor dashboard.',
        needsVerification: true,
        email: targetUser.email
      });
    }

    const cookie = createSessionCookie(targetUser.id);
    const dest = isSuperAdmin(targetUser) ? '/admin.html' : '/dashboard.html';
    return sendJson(
      res,
      200,
      {
        message: 'Signed in successfully.',
        redirectTo: dest,
        role: isSuperAdmin(targetUser) ? 'super_admin' : 'contributor'
      },
      { 'Set-Cookie': cookie }
    );
  }

  if (method === 'PUT' && pathname === '/api/auth/profile') {
    if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
    const body = await readJsonBody(req);
    const fullName = String(body.full_name || '').trim();
    const rawUsername = String(body.username || '').trim();
    const username = slugify(rawUsername || fullName || user.email.split('@')[0]);
    const bio = String(body.bio || '').trim();
    const avatarUrl = body.avatar_url !== undefined ? String(body.avatar_url || '').trim() : (user.avatar_url || '');
    if (fullName.length < 2) {
      return sendJson(res, 400, { error: 'Full name must be at least 2 characters.' });
    }
    const taken = db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(username, user.id);
    if (taken) {
      return sendJson(res, 409, { error: 'That username is already taken. Please choose another.' });
    }
    db.prepare('UPDATE users SET full_name = ?, username = ?, bio = ?, avatar_url = ? WHERE id = ?')
      .run(fullName, username, bio, avatarUrl, user.id);
    db.prepare('UPDATE articles SET author_name = ? WHERE author_id = ?').run(fullName, user.id);
    return sendJson(res, 200, { message: 'Profile updated successfully.', username });
  }

  if (method === 'PUT' && pathname === '/api/auth/password') {
    if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
    const body = await readJsonBody(req);
    const currentPassword = String(body.current_password || '');
    const newPassword = String(body.new_password || '');
    const fullUser = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
    if (fullUser.password_hash && !verifyPassword(currentPassword, fullUser.password_hash)) {
      return sendJson(res, 400, { error: 'Current password is incorrect.' });
    }
    if (newPassword.length < 8) {
      return sendJson(res, 400, { error: 'New password must be at least 8 characters long.' });
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
    return sendJson(res, 200, { message: 'Password updated successfully.' });
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const clearCookie = clearSessionCookie(req);
    return sendJson(res, 200, { message: 'Signed out.' }, { 'Set-Cookie': clearCookie });
  }

  if (method === 'POST' && pathname === '/api/auth/forgot-password') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const targetUser = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (targetUser) {
      await issueOtpForUser(targetUser, 'reset_password');
    }
    return sendJson(res, 200, {
      message: 'If an account exists for that email, a 6-digit password reset code has been sent.'
    });
  }

  if (method === 'POST' && pathname === '/api/auth/reset-password') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const otp = String(body.otp || '').trim();
    const newPassword = String(body.new_password || '');

    if (newPassword.length < 8) {
      return sendJson(res, 400, { error: 'New password must be at least 8 characters long.' });
    }

    const targetUser = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!targetUser) {
      return sendJson(res, 400, { error: 'Invalid reset request.' });
    }

    const now = Math.floor(Date.now() / 1000);
    const otpRow = db.prepare(`
      SELECT * FROM email_otps
      WHERE user_id = ? AND purpose = 'reset_password' AND used = 0 AND expires_at > ?
      ORDER BY id DESC LIMIT 1
    `).get(targetUser.id, now);

    if (!otpRow || otpRow.otp_hash !== hashToken(otp)) {
      return sendJson(res, 400, { error: 'Invalid or expired reset code.' });
    }

    db.prepare('UPDATE email_otps SET used = 1 WHERE id = ?').run(otpRow.id);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), targetUser.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetUser.id);

    return sendJson(res, 200, { message: 'Password updated successfully. You can now sign in.' });
  }

  // Google OAuth 2.0
  function getGoogleRedirectUri() {
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:8080';
    const proto = req.headers['x-forwarded-proto'] || (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
    const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    if (env.GOOGLE_REDIRECT_URI && (!env.GOOGLE_REDIRECT_URI.includes('localhost') || isLocalHost)) {
      return env.GOOGLE_REDIRECT_URI;
    }
    return `${proto}://${host}/api/auth/google/callback`;
  }

  if (method === 'GET' && pathname === '/api/auth/google') {
    const host = req.headers['x-forwarded-host'] || req.headers.host || '';
    const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      return redirect(res, isLocalHost ? '/sign-in.html?google_local=1' : '/sign-in.html?error=google_not_configured');
    }
    const state = crypto.randomBytes(16).toString('hex');
    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
    authUrl.searchParams.set('redirect_uri', getGoogleRedirectUri());
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'openid email profile');
    authUrl.searchParams.set('state', state);
    return redirect(res, authUrl.toString());
  }

  if (method === 'POST' && pathname === '/api/auth/google-local') {
    if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
      return sendJson(res, 400, { error: 'Use standard Google OAuth flow.' });
    }
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const fullName = String(body.full_name || '').trim() || email.split('@')[0];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { error: 'Please enter a valid Google email address.' });
    }
    if (email === env.SUPER_ADMIN_EMAIL) {
      return sendJson(res, 403, { error: 'Please sign in with your Super Admin password.' });
    }
    let targetUser = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!targetUser) {
      const ins = db.prepare(
        `INSERT INTO users (full_name, email, role, email_verified, google_id, status)
         VALUES (?, ?, 'contributor', 1, 'local-google', 'active')`
      ).run(fullName, email);
      targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(ins.lastInsertRowid));
    } else {
      db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(targetUser.id);
    }
    if (targetUser.status !== 'active') {
      return sendJson(res, 403, { error: 'Account suspended.' });
    }
    const cookie = createSessionCookie(targetUser.id);
    return sendJson(res, 200, { message: 'Signed in with Google.', redirectTo: '/dashboard.html' }, { 'Set-Cookie': cookie });
  }

  if (method === 'GET' && pathname === '/api/auth/google/callback') {
    const code = reqUrl.searchParams.get('code');
    if (!code || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      return redirect(res, '/sign-in.html?error=google_auth_failed');
    }
    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: getGoogleRedirectUri(),
          grant_type: 'authorization_code'
        })
      });
      const tokenData = await tokenRes.json();
      if (!tokenData.access_token) {
        return redirect(res, '/sign-in.html?error=google_auth_failed');
      }
      const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      });
      const profile = await userRes.json();
      const email = String(profile.email || '').trim().toLowerCase();
      if (!email || !profile.email_verified) {
        return redirect(res, '/sign-in.html?error=google_email_unverified');
      }

      let targetUser = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (!targetUser) {
        const ins = db.prepare(
          `INSERT INTO users (full_name, email, role, email_verified, google_id, status)
           VALUES (?, ?, 'contributor', 1, ?, 'active')`
        ).run(profile.name || email.split('@')[0], email, profile.sub);
        targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(ins.lastInsertRowid));
      } else {
        db.prepare('UPDATE users SET email_verified = 1, google_id = COALESCE(google_id, ?) WHERE id = ?').run(
          profile.sub,
          targetUser.id
        );
      }

      if (targetUser.status !== 'active') {
        return redirect(res, '/sign-in.html?error=account_suspended');
      }

      const cookie = createSessionCookie(targetUser.id);
      const dest = isSuperAdmin(targetUser) ? '/admin.html' : '/dashboard.html';
      res.writeHead(302, { Location: dest, 'Set-Cookie': cookie });
      res.end();
      return;
    } catch {
      return redirect(res, '/sign-in.html?error=google_auth_failed');
    }
  }

  // =========================================================================
  // 3. Public Blog & Contact APIs
  // =========================================================================
  if (method === 'GET' && pathname === '/api/categories') {
    const categories = db.prepare(`
      SELECT c.*, COUNT(a.id) AS article_count
      FROM categories c
      LEFT JOIN articles a ON a.category_slug = c.slug AND a.status = 'published'
      GROUP BY c.id
      ORDER BY c.id ASC
    `).all();
    return sendJson(res, 200, { categories });
  }

  if (method === 'GET' && pathname === '/api/articles') {
    const cat = reqUrl.searchParams.get('cat');
    const q = (reqUrl.searchParams.get('q') || '').trim().toLowerCase();

    let rows = db.prepare(`
      SELECT a.id, a.slug, a.title, a.category_slug, c.name AS category_name,
             a.excerpt, a.featured_image, a.author_name, u.username AS author_username,
             a.read_time_min, a.is_featured, a.published_at, a.created_at
      FROM articles a
      LEFT JOIN categories c ON c.slug = a.category_slug
      LEFT JOIN users u ON u.id = a.author_id
      WHERE a.status = 'published'
      ORDER BY a.is_featured DESC, COALESCE(a.published_at, a.created_at) DESC
    `).all();

    if (cat && cat !== 'all') {
      rows = rows.filter((r) => r.category_slug === cat);
    }
    if (q) {
      rows = rows.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.excerpt.toLowerCase().includes(q) ||
          r.author_name.toLowerCase().includes(q) ||
          (r.category_name || '').toLowerCase().includes(q)
      );
    }

    return sendJson(res, 200, { articles: rows });
  }

  if (method === 'GET' && pathname.startsWith('/api/articles/')) {
    const slug = pathname.replace('/api/articles/', '').trim();
    const article = db.prepare(`
      SELECT a.*, c.name AS category_name, u.username AS author_username, u.avatar_url AS author_avatar
      FROM articles a
      LEFT JOIN categories c ON c.slug = a.category_slug
      LEFT JOIN users u ON u.id = a.author_id
      WHERE a.slug = ? AND a.status = 'published'
    `).get(slug);

    if (!article) {
      return sendJson(res, 404, { error: 'Article not found.' });
    }

    db.prepare('UPDATE articles SET views = COALESCE(views, 0) + 1 WHERE id = ?').run(article.id);

    // Re-enforce external link policy on output: rel="nofollow" unless Super Admin approved
    const { sanitizedHtml } = sanitizeArticleHtml(
      article.content_html,
      article.dofollow_approved === 1,
      env.BASE_URL
    );

    return sendJson(res, 200, {
      article: {
        slug: article.slug,
        title: article.title,
        category_slug: article.category_slug,
        category_name: article.category_name,
        excerpt: article.excerpt,
        content_html: sanitizedHtml,
        featured_image: article.featured_image,
        image_alt: article.image_alt || article.title,
        image_caption: article.image_caption || '',
        faqs: JSON.parse(article.faqs_json || '[]'),
        meta_title: article.meta_title || article.title,
        meta_description: article.meta_description || article.excerpt,
        canonical_url: article.canonical_url || `${env.BASE_URL}/blog/${article.slug}`,
        author_name: article.author_name,
        author_username: article.author_username || '',
        author_avatar: article.author_avatar || '',
        read_time_min: article.read_time_min,
        published_at: article.published_at || article.created_at
      }
    });
  }

  if (method === 'GET' && pathname.startsWith('/api/authors/')) {
    const uname = slugify(pathname.replace('/api/authors/', '').trim());
    let author = db.prepare(
      'SELECT id, full_name, username, email, bio, avatar_url, created_at FROM users WHERE username = ?'
    ).get(uname);

    if (!author) {
      // Fallback match by slugified full_name if username not saved yet
      const allUsers = db.prepare('SELECT id, full_name, username, email, bio, avatar_url, created_at FROM users').all();
      author = allUsers.find((u) => slugify(u.username || u.full_name) === uname) || null;
    }

    if (!author) {
      return sendJson(res, 404, { error: 'Author profile not found.' });
    }

    const articles = db.prepare(`
      SELECT a.slug, a.title, a.category_slug, c.name AS category_name,
             a.excerpt, a.featured_image, a.read_time_min, a.published_at, a.created_at
      FROM articles a
      LEFT JOIN categories c ON c.slug = a.category_slug
      WHERE a.author_id = ? AND a.status = 'published'
      ORDER BY COALESCE(a.published_at, a.created_at) DESC
    `).all(author.id);

    return sendJson(res, 200, {
      author: {
        full_name: author.full_name,
        username: author.username || slugify(author.full_name),
        email: author.email,
        bio: author.bio || '',
        avatar_url: author.avatar_url || '',
        created_at: author.created_at
      },
      articles
    });
  }

  if (method === 'POST' && pathname === '/api/contact') {
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim();
    const subject = String(body.subject || '').trim();
    const message = String(body.message || '').trim();

    if (!name || !email || !subject || !message) {
      return sendJson(res, 400, { error: 'All fields are required.' });
    }

    db.prepare(
      'INSERT INTO contact_messages (name, email, subject, message) VALUES (?, ?, ?, ?)'
    ).run(name, email, subject, message);

    return sendJson(res, 201, { message: 'Thank you! Your message has been sent to our editorial team.' });
  }

  // =========================================================================
  // 4. Contributor APIs (Authenticated + Verified Email Required)
  // =========================================================================
  if (pathname.startsWith('/api/contributor/') || pathname === '/api/upload') {
    if (!user) {
      return sendJson(res, 401, { error: 'Authentication required.' });
    }
    if (!user.email_verified) {
      return sendJson(res, 403, { error: 'Please verify your email address before accessing contributor tools.' });
    }
  }

  if (method === 'POST' && pathname === '/api/upload') {
    const body = await readJsonBody(req, 10 * 1024 * 1024);
    const dataUrl = String(body.dataUrl || '');
    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return sendJson(res, 400, { error: 'Invalid image format. Please upload PNG, JPG, WEBP, or GIF.' });
    }
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length > 5 * 1024 * 1024) {
      return sendJson(res, 400, { error: 'Image size must be under 5 MB.' });
    }
    const filename = `img-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
    return sendJson(res, 201, { url: `/uploads/${filename}` });
  }

  if (method === 'GET' && pathname === '/api/contributor/articles') {
    const articles = db.prepare(`
      SELECT a.*, c.name AS category_name
      FROM articles a
      LEFT JOIN categories c ON c.slug = a.category_slug
      WHERE a.author_id = ?
      ORDER BY a.updated_at DESC
    `).all(user.id);

    const history = db.prepare(`
      SELECT h.*, a.title AS article_title
      FROM article_history h
      JOIN articles a ON a.id = h.article_id
      WHERE a.author_id = ?
      ORDER BY h.created_at DESC
      LIMIT 30
    `).all(user.id);

    return sendJson(res, 200, { articles, history });
  }

  if (method === 'POST' && pathname === '/api/contributor/articles') {
    const body = await readJsonBody(req);
    const title = String(body.title || '').trim();
    const categorySlug = String(body.category_slug || 'technology').trim();
    const excerpt = String(body.excerpt || '').trim();
    const rawContent = String(body.content_html || '').trim();
    const featuredImage = String(body.featured_image || '').trim();
    const imageAlt = String(body.image_alt || '').trim();
    const imageCaption = String(body.image_caption || '').trim();
    const faqs = Array.isArray(body.faqs)
      ? body.faqs.filter((f) => f && String(f.question || '').trim() && String(f.answer || '').trim())
      : [];
    const metaTitle = String(body.meta_title || '').trim();
    const metaDescription = String(body.meta_description || '').trim();
    const canonicalUrl = String(body.canonical_url || '').trim();
    const customSlug = String(body.slug || '').trim();
    const submitAction = body.action === 'submit' ? 'pending_review' : 'draft';
    const requestDoFollow = body.dofollow_requested ? 1 : 0;

    if (title.length < 5) {
      return sendJson(res, 400, { error: 'Article title must be at least 5 characters.' });
    }

    const plainWords = rawContent.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    if (submitAction === 'pending_review') {
      if (!body.original_confirmed) {
        return sendJson(res, 400, { error: 'Please confirm that this article is your original work.' });
      }
      if (plainWords < 800) {
        return sendJson(res, 400, { error: `Articles need at least 800 words before submission (currently ${plainWords} words). You can save as Draft at any length.` });
      }
      if (faqs.length < 3) {
        return sendJson(res, 400, { error: 'Please include at least 3 FAQs with questions and answers.' });
      }
      if (metaTitle.length < 10 || metaDescription.length < 60) {
        return sendJson(res, 400, { error: 'Please complete SEO Meta title (min 10 chars) and Meta description (min 60 chars).' });
      }
    }

    // Server strictly enforces nofollow by default; contributors can NEVER enable DoFollow
    const { sanitizedHtml, externalLinks } = sanitizeArticleHtml(rawContent, false, env.BASE_URL);
    const linkCount = externalLinks.length;
    const feeUsd = requestDoFollow ? Math.max(1, linkCount) * 10 : 0;
    const slug = uniqueSlug(customSlug || title);
    const readTime = estimateReadTime(sanitizedHtml);

    const ins = db.prepare(`
      INSERT INTO articles (
        slug, title, category_slug, excerpt, content_html, featured_image,
        image_alt, image_caption, faqs_json, meta_title, meta_description, canonical_url,
        author_id, author_name, author_email, status,
        dofollow_requested, dofollow_approved, dofollow_link_count, dofollow_fee_usd,
        external_links_json, read_time_min
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `).run(
      slug,
      title,
      categorySlug,
      excerpt,
      sanitizedHtml,
      featuredImage,
      imageAlt,
      imageCaption,
      JSON.stringify(faqs),
      metaTitle,
      metaDescription,
      canonicalUrl,
      user.id,
      user.full_name,
      user.email,
      submitAction,
      requestDoFollow,
      linkCount,
      feeUsd,
      JSON.stringify(externalLinks),
      readTime
    );

    const articleId = Number(ins.lastInsertRowid);
    recordHistory(
      articleId,
      user.id,
      'contributor',
      submitAction === 'pending_review' ? 'Submitted for review' : 'Saved draft',
      requestDoFollow ? `DoFollow requested ($${feeUsd})` : ''
    );

    return sendJson(res, 201, {
      message: submitAction === 'pending_review' ? 'Article submitted for editorial review!' : 'Draft saved.',
      articleId
    });
  }

  if (method === 'PUT' && pathname.startsWith('/api/contributor/articles/')) {
    const articleId = parseInt(pathname.replace('/api/contributor/articles/', ''), 10);
    const existing = db.prepare('SELECT * FROM articles WHERE id = ? AND author_id = ?').get(articleId, user.id);
    if (!existing) {
      return sendJson(res, 404, { error: 'Article not found.' });
    }
    if (existing.status === 'published') {
      return sendJson(res, 403, { error: 'Published articles cannot be edited directly by contributors.' });
    }

    const body = await readJsonBody(req);
    const title = String(body.title || existing.title).trim();
    const categorySlug = String(body.category_slug || existing.category_slug).trim();
    const excerpt = String(body.excerpt !== undefined ? body.excerpt : existing.excerpt).trim();
    const rawContent = String(body.content_html !== undefined ? body.content_html : existing.content_html).trim();
    const featuredImage = String(body.featured_image !== undefined ? body.featured_image : existing.featured_image).trim();
    const imageAlt = String(body.image_alt !== undefined ? body.image_alt : existing.image_alt).trim();
    const imageCaption = String(body.image_caption !== undefined ? body.image_caption : existing.image_caption).trim();
    const faqs = Array.isArray(body.faqs)
      ? body.faqs.filter((f) => f && String(f.question || '').trim() && String(f.answer || '').trim())
      : JSON.parse(existing.faqs_json || '[]');
    const metaTitle = String(body.meta_title !== undefined ? body.meta_title : existing.meta_title).trim();
    const metaDescription = String(body.meta_description !== undefined ? body.meta_description : existing.meta_description).trim();
    const canonicalUrl = String(body.canonical_url !== undefined ? body.canonical_url : existing.canonical_url).trim();
    const nextStatus = body.action === 'submit' ? 'pending_review' : 'draft';
    const requestDoFollow = body.dofollow_requested ? 1 : 0;

    const plainWords = rawContent.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    if (nextStatus === 'pending_review') {
      if (!body.original_confirmed) {
        return sendJson(res, 400, { error: 'Please confirm that this article is your original work.' });
      }
      if (plainWords < 800) {
        return sendJson(res, 400, { error: `Articles need at least 800 words before submission (currently ${plainWords} words).` });
      }
      if (faqs.length < 3) {
        return sendJson(res, 400, { error: 'Please include at least 3 FAQs with questions and answers.' });
      }
      if (metaTitle.length < 10 || metaDescription.length < 60) {
        return sendJson(res, 400, { error: 'Please complete SEO Meta title (min 10 chars) and Meta description (min 60 chars).' });
      }
    }

    // Server strictly enforces nofollow; dofollow_approved remains 0
    const { sanitizedHtml, externalLinks } = sanitizeArticleHtml(rawContent, false, env.BASE_URL);
    const linkCount = externalLinks.length;
    const feeUsd = requestDoFollow ? Math.max(1, linkCount) * 10 : 0;
    const readTime = estimateReadTime(sanitizedHtml);

    db.prepare(`
      UPDATE articles
      SET title = ?, category_slug = ?, excerpt = ?, content_html = ?, featured_image = ?,
          image_alt = ?, image_caption = ?, faqs_json = ?, meta_title = ?, meta_description = ?, canonical_url = ?,
          status = ?, dofollow_requested = ?, dofollow_approved = 0,
          dofollow_link_count = ?, dofollow_fee_usd = ?, external_links_json = ?,
          read_time_min = ?, updated_at = datetime('now')
      WHERE id = ? AND author_id = ?
    `).run(
      title,
      categorySlug,
      excerpt,
      sanitizedHtml,
      featuredImage,
      imageAlt,
      imageCaption,
      JSON.stringify(faqs),
      metaTitle,
      metaDescription,
      canonicalUrl,
      nextStatus,
      requestDoFollow,
      linkCount,
      feeUsd,
      JSON.stringify(externalLinks),
      readTime,
      articleId,
      user.id
    );

    recordHistory(
      articleId,
      user.id,
      'contributor',
      nextStatus === 'pending_review' ? 'Resubmitted for review' : 'Updated draft'
    );

    return sendJson(res, 200, {
      message: nextStatus === 'pending_review' ? 'Article submitted for review!' : 'Draft updated.'
    });
  }

  // =========================================================================
  // 5. Private Super Admin APIs (Strict Server-Side Authorization)
  // =========================================================================
  if (pathname.startsWith('/api/admin/')) {
    if (!user) {
      return sendJson(res, 401, { error: 'Authentication required.' });
    }
    if (!isSuperAdmin(user)) {
      return sendJson(res, 403, { error: 'Forbidden: Super Admin access required.' });
    }
  }

  if (method === 'GET' && pathname === '/api/admin/overview') {
    const articles = db.prepare(`
      SELECT a.*, c.name AS category_name
      FROM articles a
      LEFT JOIN categories c ON c.slug = a.category_slug
      ORDER BY a.created_at DESC
    `).all();

    const dailyCount = db.prepare("SELECT COUNT(*) AS cnt FROM articles WHERE date(created_at) = date('now')").get().cnt;
    const weeklyCount = db.prepare("SELECT COUNT(*) AS cnt FROM articles WHERE created_at >= datetime('now', '-7 days')").get().cnt;
    const monthlyCount = db.prepare("SELECT COUNT(*) AS cnt FROM articles WHERE created_at >= datetime('now', '-30 days')").get().cnt;

    const contributors = db.prepare(`
      SELECT u.id, u.full_name, u.email, u.role, u.email_verified, u.status, u.avatar_url, u.created_at,
             COUNT(a.id) AS article_count
      FROM users u
      LEFT JOIN articles a ON a.author_id = u.id
      WHERE u.role = 'contributor'
      GROUP BY u.id
      ORDER BY u.created_at DESC
    `).all();

    const categories = db.prepare(`
      SELECT c.*, COUNT(a.id) AS article_count
      FROM categories c
      LEFT JOIN articles a ON a.category_slug = c.slug
      GROUP BY c.id
      ORDER BY c.id ASC
    `).all();

    const messages = db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 50').all();

    const dofollowLogs = db.prepare(`
      SELECT h.notes AS url, h.created_at, a.title AS article_title
      FROM article_history h
      JOIN articles a ON a.id = h.article_id
      WHERE h.action = 'Enabled DoFollow link'
      ORDER BY h.created_at DESC
    `).all();

    return sendJson(res, 200, {
      stats: { dailyCount, weeklyCount, monthlyCount },
      articles,
      contributors,
      categories,
      messages,
      dofollowLogs
    });
  }

  if (method === 'GET' && pathname.match(/^\/api\/admin\/articles\/\d+$/)) {
    const articleId = parseInt(pathname.split('/')[4], 10);
    const article = db.prepare(`
      SELECT a.*, c.name AS category_name
      FROM articles a
      LEFT JOIN categories c ON c.slug = a.category_slug
      WHERE a.id = ?
    `).get(articleId);
    if (!article) return sendJson(res, 404, { error: 'Article not found.' });
    const history = db.prepare('SELECT * FROM article_history WHERE article_id = ? ORDER BY created_at DESC').all(articleId);
    return sendJson(res, 200, { article, history });
  }

  if (method === 'POST' && pathname === '/api/admin/dofollow-by-url') {
    const body = await readJsonBody(req);
    const targetUrl = String(body.url || '').trim();
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      return sendJson(res, 400, { error: 'Please enter a valid external website URL (starting with http:// or https://).' });
    }

    const candidates = db.prepare("SELECT * FROM articles WHERE status != 'draft'").all();
    let updatedCount = 0;

    for (const art of candidates) {
      let matched = false;
      const updatedHtml = String(art.content_html || '').replace(/<a\b([^>]*)>/gi, (fullMatch, attrs) => {
        const hrefMatch = attrs.match(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const href = hrefMatch ? (hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '').trim() : '';
        if (href === targetUrl) {
          matched = true;
          return `<a href="${href.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer">`;
        }
        return fullMatch;
      });

      if (matched) {
        db.prepare("UPDATE articles SET content_html = ?, dofollow_approved = 1, updated_at = datetime('now') WHERE id = ?")
          .run(updatedHtml, art.id);
        recordHistory(art.id, user.id, 'super_admin', 'Enabled DoFollow link', targetUrl);
        updatedCount += 1;
      }
    }

    if (updatedCount === 0) {
      return sendJson(res, 404, { error: `No submitted or published article contains the exact URL: ${targetUrl}` });
    }

    return sendJson(res, 200, {
      message: `Success! Updated ${updatedCount} article${updatedCount > 1 ? 's' : ''} to DoFollow for ${targetUrl}.`,
      updatedCount
    });
  }

  if (method === 'POST' && pathname.match(/^\/api\/admin\/articles\/\d+\/review$/)) {
    const articleId = parseInt(pathname.split('/')[4], 10);
    const article = db.prepare('SELECT * FROM articles WHERE id = ?').get(articleId);
    if (!article) return sendJson(res, 404, { error: 'Article not found.' });

    const body = await readJsonBody(req);
    const allowedStatuses = ['approved', 'rejected', 'published', 'pending_review', 'draft'];
    const nextStatus = allowedStatuses.includes(body.status) ? body.status : article.status;
    const feedback = body.feedback !== undefined ? String(body.feedback).trim() : article.admin_feedback;
    const title = body.title ? String(body.title).trim() : article.title;
    const excerpt = body.excerpt ? String(body.excerpt).trim() : article.excerpt;
    const categorySlug = body.category_slug ? String(body.category_slug).trim() : article.category_slug;
    const isFeatured = body.is_featured !== undefined ? (body.is_featured ? 1 : 0) : article.is_featured;
    const publishedAt = nextStatus === 'published' ? (article.published_at || new Date().toISOString()) : article.published_at;

    db.prepare(`
      UPDATE articles
      SET status = ?, admin_feedback = ?, title = ?, excerpt = ?, category_slug = ?,
          is_featured = ?, published_at = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextStatus, feedback, title, excerpt, categorySlug, isFeatured, publishedAt, articleId);

    recordHistory(articleId, user.id, 'super_admin', `Status changed to ${nextStatus}`, feedback);
    return sendJson(res, 200, { message: `Article updated to ${nextStatus}.` });
  }

  if (method === 'POST' && pathname.match(/^\/api\/admin\/articles\/\d+\/dofollow$/)) {
    const articleId = parseInt(pathname.split('/')[4], 10);
    const article = db.prepare('SELECT * FROM articles WHERE id = ?').get(articleId);
    if (!article) return sendJson(res, 404, { error: 'Article not found.' });

    const body = await readJsonBody(req);
    const approve = Boolean(body.approve);

    // Re-sanitize HTML on the server with the updated DoFollow permission
    const { sanitizedHtml } = sanitizeArticleHtml(article.content_html, approve, env.BASE_URL);

    db.prepare(`
      UPDATE articles
      SET dofollow_approved = ?, content_html = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(approve ? 1 : 0, sanitizedHtml, articleId);

    recordHistory(
      articleId,
      user.id,
      'super_admin',
      approve ? 'Approved DoFollow links' : 'Set external links to NoFollow'
    );

    return sendJson(res, 200, {
      message: approve ? 'DoFollow links approved and enabled.' : 'External links set to rel="nofollow".'
    });
  }

  if (method === 'POST' && pathname === '/api/admin/categories') {
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const description = String(body.description || '').trim();
    if (!name) return sendJson(res, 400, { error: 'Category name is required.' });
    const slug = slugify(name);
    db.prepare('INSERT OR IGNORE INTO categories (slug, name, description) VALUES (?, ?, ?)').run(slug, name, description);
    return sendJson(res, 201, { message: 'Category added.', slug });
  }

  if (method === 'PUT' && pathname.match(/^\/api\/admin\/categories\/\d+$/)) {
    const catId = parseInt(pathname.split('/')[4], 10);
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const description = String(body.description || '').trim();
    if (!name) return sendJson(res, 400, { error: 'Category name is required.' });
    db.prepare('UPDATE categories SET name = ?, description = ? WHERE id = ?').run(name, description, catId);
    return sendJson(res, 200, { message: 'Category updated.' });
  }

  if (method === 'DELETE' && pathname.match(/^\/api\/admin\/categories\/\d+$/)) {
    const catId = parseInt(pathname.split('/')[4], 10);
    const cat = db.prepare('SELECT slug FROM categories WHERE id = ?').get(catId);
    if (!cat) return sendJson(res, 404, { error: 'Category not found.' });
    const used = db.prepare('SELECT COUNT(*) AS cnt FROM articles WHERE category_slug = ?').get(cat.slug).cnt;
    if (used > 0) {
      return sendJson(res, 400, { error: `Cannot delete category with ${used} existing article(s).` });
    }
    db.prepare('DELETE FROM categories WHERE id = ?').run(catId);
    return sendJson(res, 200, { message: 'Category deleted.' });
  }

  if (method === 'POST' && pathname.match(/^\/api\/admin\/contributors\/\d+\/status$/)) {
    const contribId = parseInt(pathname.split('/')[4], 10);
    const body = await readJsonBody(req);
    const nextStatus = body.status === 'suspended' ? 'suspended' : 'active';
    db.prepare("UPDATE users SET status = ? WHERE id = ? AND role = 'contributor'").run(nextStatus, contribId);
    return sendJson(res, 200, { message: `Contributor account ${nextStatus}.` });
  }

  if (method === 'GET' && pathname.match(/^\/api\/admin\/articles\/\d+\/history$/)) {
    const articleId = parseInt(pathname.split('/')[4], 10);
    const history = db.prepare('SELECT * FROM article_history WHERE article_id = ? ORDER BY created_at DESC').all(articleId);
    return sendJson(res, 200, { history });
  }

  if (method === 'GET' && pathname.startsWith('/author/')) {
    return serveStaticFile(res, path.join(ROOT_DIR, 'author.html'));
  }

  if (method === 'GET' && pathname.startsWith('/blog/') && pathname.length > 6) {
    return serveStaticFile(res, path.join(ROOT_DIR, 'post.html'));
  }

  if (method === 'GET' && pathname === '/post.html' && reqUrl.searchParams.get('slug')) {
    return redirect(res, `/blog/${encodeURIComponent(reqUrl.searchParams.get('slug'))}`);
  }

  // =========================================================================
  // 6. Static Asset Serving
  // =========================================================================
  if (method === 'GET' || method === 'HEAD') {
    let safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const resolved = path.resolve(ROOT_DIR, safeRel);
    if (!resolved.startsWith(ROOT_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    return serveStaticFile(res, resolved);
  }

  sendJson(res, 404, { error: 'Endpoint not found.' });
}

function requestHandler(req, res) {
  return handleRequest(req, res).catch((err) => {
    console.error('Server error:', err);
    if (!res.headersSent) {
      if (err.message === 'PAYLOAD_TOO_LARGE') {
        return sendJson(res, 413, { error: 'Article or image payload is too large (max 20 MB).' });
      }
      if (err.message === 'INVALID_JSON') {
        return sendJson(res, 400, { error: 'Invalid request body.' });
      }
      sendJson(res, 500, { error: 'Internal server error.' });
    }
  });
}

function startServer(port = env.PORT) {
  const server = http.createServer(requestHandler);

  server.listen(port, () => {
    console.log(`ReadMint server running at http://localhost:${port}`);
  });
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { startServer, requestHandler, db, env };
