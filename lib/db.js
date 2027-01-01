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
      username TEXT DEFAULT '',
      website_url TEXT DEFAULT '',
      social_links_json TEXT NOT NULL DEFAULT '{}',
      deleted_at TEXT,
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

    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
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
      meta_keywords TEXT DEFAULT '',
      canonical_url TEXT DEFAULT '',
      author_id INTEGER NOT NULL,
      author_name TEXT NOT NULL,
      author_email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'pending_review', 'under_review', 'revision_requested', 'resubmitted', 'approved', 'rejected', 'published')),
      admin_feedback TEXT DEFAULT '',
      dofollow_requested INTEGER NOT NULL DEFAULT 0,
      dofollow_approved INTEGER NOT NULL DEFAULT 0,
      dofollow_link_count INTEGER NOT NULL DEFAULT 0,
      dofollow_fee_usd INTEGER NOT NULL DEFAULT 0,
      external_links_json TEXT NOT NULL DEFAULT '[]',
      read_time_min INTEGER NOT NULL DEFAULT 5,
      is_featured INTEGER NOT NULL DEFAULT 0,
      views INTEGER NOT NULL DEFAULT 0,
      deleted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      published_at TEXT,
      FOREIGN KEY(author_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS article_tags (
      article_id INTEGER NOT NULL,
      tag_id INTEGER NOT NULL,
      PRIMARY KEY (article_id, tag_id),
      FOREIGN KEY(article_id) REFERENCES articles(id) ON DELETE CASCADE,
      FOREIGN KEY(tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS article_faqs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER NOT NULL,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(article_id) REFERENCES articles(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS article_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER NOT NULL,
      editor_id INTEGER,
      title TEXT NOT NULL,
      excerpt TEXT NOT NULL DEFAULT '',
      content_html TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(article_id) REFERENCES articles(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS editorial_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER NOT NULL,
      author_id INTEGER,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(article_id) REFERENCES articles(id) ON DELETE CASCADE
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
      status TEXT NOT NULL DEFAULT 'new',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'unsubscribed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS redirects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_path TEXT NOT NULL UNIQUE,
      to_path TEXT NOT NULL,
      status_code INTEGER NOT NULL DEFAULT 301,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe migrations for existing DBs
  const migrations = [
    "ALTER TABLE users ADD COLUMN avatar_url TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN username TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN website_url TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN social_links_json TEXT NOT NULL DEFAULT '{}'",
    "ALTER TABLE users ADD COLUMN deleted_at TEXT",
    'ALTER TABLE articles ADD COLUMN views INTEGER NOT NULL DEFAULT 0',
    "ALTER TABLE articles ADD COLUMN image_alt TEXT DEFAULT ''",
    "ALTER TABLE articles ADD COLUMN image_caption TEXT DEFAULT ''",
    "ALTER TABLE articles ADD COLUMN faqs_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE articles ADD COLUMN meta_title TEXT DEFAULT ''",
    "ALTER TABLE articles ADD COLUMN meta_description TEXT DEFAULT ''",
    "ALTER TABLE articles ADD COLUMN meta_keywords TEXT DEFAULT ''",
    "ALTER TABLE articles ADD COLUMN canonical_url TEXT DEFAULT ''",
    "ALTER TABLE articles ADD COLUMN deleted_at TEXT",
    "ALTER TABLE contact_messages ADD COLUMN status TEXT NOT NULL DEFAULT 'new'"
  ];
  for (const sql of migrations) {
    try { db.exec(sql); } catch {}
  }

  // Upgrade articles CHECK constraint if an older DB only allows 5 statuses
  try {
    const schemaRow = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='articles'").get();
    if (schemaRow && schemaRow.sql && !schemaRow.sql.includes("'under_review'")) {
      db.exec(`
        PRAGMA foreign_keys = OFF;
        BEGIN TRANSACTION;
        CREATE TABLE articles_migrated (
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
          meta_keywords TEXT DEFAULT '',
          canonical_url TEXT DEFAULT '',
          author_id INTEGER NOT NULL,
          author_name TEXT NOT NULL,
          author_email TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'pending_review', 'under_review', 'revision_requested', 'resubmitted', 'approved', 'rejected', 'published')),
          admin_feedback TEXT DEFAULT '',
          dofollow_requested INTEGER NOT NULL DEFAULT 0,
          dofollow_approved INTEGER NOT NULL DEFAULT 0,
          dofollow_link_count INTEGER NOT NULL DEFAULT 0,
          dofollow_fee_usd INTEGER NOT NULL DEFAULT 0,
          external_links_json TEXT NOT NULL DEFAULT '[]',
          read_time_min INTEGER NOT NULL DEFAULT 5,
          is_featured INTEGER NOT NULL DEFAULT 0,
          views INTEGER NOT NULL DEFAULT 0,
          deleted_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          published_at TEXT,
          FOREIGN KEY(author_id) REFERENCES users(id) ON DELETE CASCADE
        );
        INSERT INTO articles_migrated (
          id, slug, title, category_slug, excerpt, content_html, featured_image,
          image_alt, image_caption, faqs_json, meta_title, meta_description, meta_keywords, canonical_url,
          author_id, author_name, author_email, status, admin_feedback,
          dofollow_requested, dofollow_approved, dofollow_link_count, dofollow_fee_usd,
          external_links_json, read_time_min, is_featured, views, deleted_at, created_at, updated_at, published_at
        )
        SELECT
          id, slug, title, category_slug, excerpt, content_html, featured_image,
          COALESCE(image_alt, ''), COALESCE(image_caption, ''), COALESCE(faqs_json, '[]'),
          COALESCE(meta_title, ''), COALESCE(meta_description, ''), COALESCE(meta_keywords, ''), COALESCE(canonical_url, ''),
          author_id, author_name, author_email, status, COALESCE(admin_feedback, ''),
          COALESCE(dofollow_requested, 0), COALESCE(dofollow_approved, 0), COALESCE(dofollow_link_count, 0), COALESCE(dofollow_fee_usd, 0),
          COALESCE(external_links_json, '[]'), COALESCE(read_time_min, 5), COALESCE(is_featured, 0), COALESCE(views, 0),
          deleted_at, created_at, updated_at, published_at
        FROM articles;
        DROP TABLE articles;
        ALTER TABLE articles_migrated RENAME TO articles;
        COMMIT;
        PRAGMA foreign_keys = ON;
      `);
    }
  } catch {}

  // Create indexes safely
  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_articles_status ON articles(status)',
    'CREATE INDEX IF NOT EXISTS idx_articles_category ON articles(category_slug)',
    'CREATE INDEX IF NOT EXISTS idx_articles_author ON articles(author_id)',
    'CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published_at)',
    'CREATE INDEX IF NOT EXISTS idx_redirects_from ON redirects(from_path)'
  ];
  for (const idxSql of indexes) {
    try { db.exec(idxSql); } catch {}
  }

  // 1. Seed 20 Default ReadMint Categories (only if not already present)
  const defaultCategories = [
    ['technology', 'Technology', 'Technology trends, cloud infrastructure, hardware, and enterprise IT insights.'],
    ['artificial-intelligence', 'Artificial Intelligence', 'Applied AI workflows, machine learning, LLMs, and practical automation.'],
    ['software-development', 'Software & Development', 'Software engineering, architecture, programming best practices, and developer tools.'],
    ['web-development', 'Web Development', 'Frontend, backend, full-stack frameworks, performance, and modern web standards.'],
    ['mobile-app-development', 'Mobile App Development', 'iOS, Android, cross-platform apps, mobile UX, and app store growth.'],
    ['digital-marketing', 'Digital Marketing', 'Performance marketing, growth campaigns, analytics, and conversion optimization.'],
    ['seo-blogging', 'SEO & Blogging', 'Technical SEO, keyword research, content strategy, and editorial publishing.'],
    ['social-media-marketing', 'Social Media Marketing', 'Organic social growth, creator strategies, paid social, and brand building.'],
    ['business-entrepreneurship', 'Business & Entrepreneurship', 'Business strategy, operations, leadership, and entrepreneurial playbooks.'],
    ['startups', 'Startups', 'Bootstrapping, SaaS growth, fundraising, product-market fit, and founder lessons.'],
    ['education', 'Education', 'Modern learning systems, edtech platforms, study guides, and skill development.'],
    ['career-jobs', 'Career & Jobs', 'Career growth, resume tips, interview prep, remote work, and industry transitions.'],
    ['finance-investment', 'Finance & Investment', 'Personal finance, investing fundamentals, fintech, and wealth management.'],
    ['ecommerce', 'E-commerce', 'Online retail, store optimization, supply chain, and direct-to-consumer brands.'],
    ['cybersecurity', 'Cybersecurity', 'Application security, threat intelligence, privacy, and cloud defense.'],
    ['cloud-computing', 'Cloud Computing', 'Cloud architecture, DevOps, serverless, containers, and infrastructure scaling.'],
    ['gaming', 'Gaming', 'Cloud gaming, indie game development, esports, and gaming hardware.'],
    ['entertainment', 'Entertainment', 'Digital media, streaming trends, interactive entertainment, and creator culture.'],
    ['science-innovation', 'Science & Innovation', 'Scientific breakthroughs, space tech, biotech, and future innovations.'],
    ['lifestyle', 'Lifestyle', 'Productivity, digital wellbeing, modern work-life balance, and everyday culture.']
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
      `INSERT INTO users (full_name, email, password_hash, role, email_verified, status, bio, username)
       VALUES (?, ?, ?, 'super_admin', 1, 'active', 'Chief Editor & Administrator at ReadMint.', 'super-admin')`
    ).run('Super Admin', env.SUPER_ADMIN_EMAIL, hashPassword(env.SUPER_ADMIN_PASSWORD));
  } else if (existingAdmin.role !== 'super_admin') {
    db.prepare("UPDATE users SET role = 'super_admin', email_verified = 1 WHERE id = ?").run(existingAdmin.id);
  }

  // 3. Ensure initial Contributor account exists from .env (if configured)
  if (env.CONTRIBUTOR_EMAIL && env.CONTRIBUTOR_PASSWORD) {
    const existingContrib = db.prepare('SELECT id FROM users WHERE email = ?').get(env.CONTRIBUTOR_EMAIL);
    if (!existingContrib) {
      db.prepare(
        `INSERT INTO users (full_name, email, password_hash, role, email_verified, status, bio, username)
         VALUES (?, ?, ?, 'contributor', 1, 'active', 'Verified contributor at ReadMint.', 'readmint-contributor')`
      ).run('ReadMint Contributor', env.CONTRIBUTOR_EMAIL, hashPassword(env.CONTRIBUTOR_PASSWORD));
    }
  }

  return db;
}

module.exports = { initDatabase };
