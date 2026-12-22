const crypto = require('crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function isExternalUrl(href, siteBaseUrl = 'http://localhost:8080') {
  if (!href) return false;
  const trimmed = href.trim();
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) return false;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const siteHost = new URL(siteBaseUrl).hostname.toLowerCase();
    const targetHost = parsed.hostname.toLowerCase();
    return targetHost !== siteHost && targetHost !== 'readmint.com' && targetHost !== 'www.readmint.com';
  } catch {
    return false;
  }
}

/**
 * Sanitizes article HTML and strictly enforces rel="nofollow" on all external links
 * unless allowDoFollow === true (which can ONLY be set by Super Admin approval).
 */
function sanitizeArticleHtml(rawHtml, allowDoFollow = false, siteBaseUrl = 'http://localhost:8080') {
  let html = String(rawHtml || '');

  // Remove dangerous tags and attributes
  html = html.replace(/<\s*(script|iframe|object|embed|style|form|input|button|textarea|select)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  html = html.replace(/<\s*(script|iframe|object|embed|meta|link|base)[^>]*\/?>/gi, '');
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  html = html.replace(/href\s*=\s*(['"])\s*javascript:[\s\S]*?\1/gi, 'href="#"');

  const externalLinks = [];

  // Process every <a> tag and enforce rel attribute on the server
  html = html.replace(/<a\b([^>]*)>/gi, (fullMatch, attrs) => {
    const hrefMatch = attrs.match(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href = hrefMatch ? (hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '').trim() : '#';

    if (!isExternalUrl(href, siteBaseUrl)) {
      return `<a href="${escapeAttr(href)}">`;
    }

    externalLinks.push(href);
    const relValue = allowDoFollow ? 'noopener noreferrer' : 'nofollow noopener noreferrer';
    return `<a href="${escapeAttr(href)}" target="_blank" rel="${relValue}">`;
  });

  return {
    sanitizedHtml: html,
    externalLinks
  };
}

function escapeAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80) || 'article';
}

module.exports = {
  hashPassword,
  verifyPassword,
  hashToken,
  generateSessionToken,
  generateOtp,
  sanitizeArticleHtml,
  slugify
};
