const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT_DIR, '.env');

function parseEnvFile(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

function loadEnv() {
  if (!fs.existsSync(ENV_PATH) && !process.env.VERCEL) {
    const generatedSecret = crypto.randomBytes(32).toString('hex');
    const generatedPassword = `D24H!${crypto.randomBytes(6).toString('base64url')}9`;
    const initialEnv = [
      '# Auto-generated secure local configuration (do not commit to git)',
      'PORT=8080',
      'BASE_URL=http://localhost:8080',
      `SESSION_SECRET=${generatedSecret}`,
      '',
      '# Initial Private Super Admin Account',
      'SUPER_ADMIN_EMAIL=admin@readmint.com',
      `SUPER_ADMIN_PASSWORD=${generatedPassword}`,
      '',
      '# Initial Contributor Account',
      'CONTRIBUTOR_EMAIL=contributor@readmint.com',
      `CONTRIBUTOR_PASSWORD=C24H!${crypto.randomBytes(6).toString('base64url')}7`,
      '',
      '# SMTP Email Configuration (configure for live email OTP delivery)',
      'SMTP_HOST=',
      'SMTP_PORT=587',
      'SMTP_SECURE=false',
      'SMTP_USER=',
      'SMTP_PASS=',
      'SMTP_FROM="ReadMint <noreply@readmint.com>"',
      '',
      '# Google OAuth 2.0 Credentials',
      'GOOGLE_CLIENT_ID=',
      'GOOGLE_CLIENT_SECRET=',
      'GOOGLE_REDIRECT_URI=http://localhost:8080/api/auth/google/callback',
      ''
    ].join('\n');
    fs.writeFileSync(ENV_PATH, initialEnv, { encoding: 'utf8', mode: 0o600 });
  }

  if (fs.existsSync(ENV_PATH)) {
    const parsed = parseEnvFile(fs.readFileSync(ENV_PATH, 'utf8'));
    for (const [k, v] of Object.entries(parsed)) {
      if (process.env[k] === undefined) {
        process.env[k] = v;
      }
    }
  }

  return {
    PORT: parseInt(process.env.PORT || '8080', 10),
    BASE_URL: (process.env.BASE_URL || 'http://localhost:8080').replace(/\/+$/, ''),
    SESSION_SECRET: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    SUPER_ADMIN_EMAIL: (process.env.SUPER_ADMIN_EMAIL || 'admin@readmint.com').trim().toLowerCase(),
    SUPER_ADMIN_PASSWORD: process.env.SUPER_ADMIN_PASSWORD || '',
    CONTRIBUTOR_EMAIL: (process.env.CONTRIBUTOR_EMAIL || 'contributor@readmint.com').trim().toLowerCase(),
    CONTRIBUTOR_PASSWORD: process.env.CONTRIBUTOR_PASSWORD || '',
    SMTP_HOST: process.env.SMTP_HOST || '',
    SMTP_PORT: parseInt(process.env.SMTP_PORT || '587', 10),
    SMTP_SECURE: process.env.SMTP_SECURE === 'true',
    SMTP_USER: process.env.SMTP_USER || '',
    SMTP_PASS: process.env.SMTP_PASS || '',
    SMTP_FROM: process.env.SMTP_FROM || 'ReadMint <noreply@readmint.com>',
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
    GOOGLE_REDIRECT_URI: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:8080/api/auth/google/callback'
  };
}

module.exports = { loadEnv, ROOT_DIR };
