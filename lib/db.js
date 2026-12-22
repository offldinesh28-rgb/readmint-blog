const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./security');

function initDatabase(env) {
  const dataDir = process.env.VERCEL
    ? path.join('/tmp', 'readmint-data')
    : path.resolve(__dirname, '..', 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const dbPath = path.join(dataDir, 'blog.db');
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL DEFAULT 'contributor' CHECK(role IN ('contributor', 'super_admin')),
      email_verified INTEGER NOT NULL DEFAULT 0,
      google_id TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
      bio TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS email_otps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      email TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK(purpose IN ('verify_email', 'reset_password')),
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      category_slug TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      content_html TEXT NOT NULL,
      featured_image TEXT DEFAULT '',
      image_alt TEXT DEFAULT '',
      image_caption TEXT DEFAULT '',
      faqs_json TEXT NOT NULL DEFAULT '[]',
      meta_title TEXT DEFAULT '',
      meta_description TEXT DEFAULT '',
      canonical_url TEXT DEFAULT '',
      author_id INTEGER NOT NULL,
      author_name TEXT NOT NULL,
      author_email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'pending_review', 'approved', 'rejected', 'published')),
      admin_feedback TEXT DEFAULT '',
      dofollow_requested INTEGER NOT NULL DEFAULT 0,
      dofollow_approved INTEGER NOT NULL DEFAULT 0,
      dofollow_link_count INTEGER NOT NULL DEFAULT 0,
      dofollow_fee_usd INTEGER NOT NULL DEFAULT 0,
      external_links_json TEXT NOT NULL DEFAULT '[]',
      read_time_min INTEGER NOT NULL DEFAULT 5,
      is_featured INTEGER NOT NULL DEFAULT 0,
      views INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      published_at TEXT,
      FOREIGN KEY(author_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS article_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER NOT NULL,
      actor_id INTEGER,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(article_id) REFERENCES articles(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe migrations for existing DBs
  const migrations = [
    "ALTER TABLE users ADD COLUMN avatar_url TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN username TEXT DEFAULT ''",
    'ALTER TABLE articles ADD COLUMN views INTEGER NOT NULL DEFAULT 0',
    "ALTER TABLE articles ADD COLUMN image_alt TEXT DEFAULT ''",
    "ALTER TABLE articles ADD COLUMN image_caption TEXT DEFAULT ''",
    "ALTER TABLE articles ADD COLUMN faqs_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE articles ADD COLUMN meta_title TEXT DEFAULT ''",
    "ALTER TABLE articles ADD COLUMN meta_description TEXT DEFAULT ''",
    "ALTER TABLE articles ADD COLUMN canonical_url TEXT DEFAULT ''"
  ];
  for (const sql of migrations) {
    try { db.exec(sql); } catch {}
  }

  // 1. Seed Exact 7 Initial Categories
  const defaultCategories = [
    ['technology', 'Technology & IT', 'Practical guides on cloud infrastructure, cybersecurity, software engineering, and enterprise IT.'],
    ['education', 'Education', 'Modern learning systems, edtech platforms, career upskilling, and university innovation.'],
    ['business', 'Business & Startups', 'Bootstrapping playbooks, SaaS operations, leadership, and sustainable startup growth.'],
    ['digital-marketing', 'Digital Marketing & SEO', 'Technical SEO, search strategy, content distribution, and measurable digital growth.'],
    ['gaming', 'Gaming & Entertainment', 'Cloud gaming, indie game development, esports, and interactive entertainment trends.'],
    ['ai', 'Software, AI & Innovation', 'Applied artificial intelligence, developer tooling, automation workflows, and emerging tech.'],
    ['general-news', 'General News & Other Topics', 'Curated analysis on global digital trends, productivity, culture, and industry news.']
  ];

  const insertCat = db.prepare(
    'INSERT OR IGNORE INTO categories (slug, name, description) VALUES (?, ?, ?)'
  );
  for (const [slug, name, desc] of defaultCategories) {
    insertCat.run(slug, name, desc);
  }

  // 2. Ensure Super Admin exists from .env
  const existingAdmin = db.prepare('SELECT id, role FROM users WHERE email = ?').get(env.SUPER_ADMIN_EMAIL);
  if (!existingAdmin) {
    db.prepare(
      `INSERT INTO users (full_name, email, password_hash, role, email_verified, status, bio)
       VALUES (?, ?, ?, 'super_admin', 1, 'active', 'Chief Editor & Administrator at ReadMint.')`
    ).run('Super Admin', env.SUPER_ADMIN_EMAIL, hashPassword(env.SUPER_ADMIN_PASSWORD));
  } else if (existingAdmin.role !== 'super_admin') {
    db.prepare("UPDATE users SET role = 'super_admin', email_verified = 1 WHERE id = ?").run(existingAdmin.id);
  }

  // 3. Ensure initial Contributor account exists from .env (if configured)
  if (env.CONTRIBUTOR_EMAIL && env.CONTRIBUTOR_PASSWORD) {
    const existingContrib = db.prepare('SELECT id FROM users WHERE email = ?').get(env.CONTRIBUTOR_EMAIL);
    if (!existingContrib) {
      db.prepare(
        `INSERT INTO users (full_name, email, password_hash, role, email_verified, status, bio)
         VALUES (?, ?, ?, 'contributor', 1, 'active', 'Verified contributor at ReadMint.')`
      ).run('ReadMint Contributor', env.CONTRIBUTOR_EMAIL, hashPassword(env.CONTRIBUTOR_PASSWORD));
    }
  }

  return db;
}

module.exports = { initDatabase };
