const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

async function sendMail(env, { to, subject, text, html }) {
  // Use local outbox fallback only when SMTP is not configured
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
    const dataDir = process.env.VERCEL
      ? path.join('/tmp', 'readmint-data')
      : path.resolve(__dirname, '..', 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    const outboxPath = path.join(dataDir, 'mail-outbox.log');
    const entry = [
      '----------------------------------------',
      `Time: ${new Date().toISOString()}`,
      `To: ${to}`,
      `Subject: ${subject}`,
      `Body:\n${text}`,
      ''
    ].join('\n');
    fs.appendFileSync(outboxPath, entry, 'utf8');
    return { delivered: 'local_outbox', outboxPath };
  }

  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS
    }
  });

  await transporter.sendMail({
    from: env.SMTP_FROM,
    to,
    subject,
    text,
    html
  });

  return { delivered: 'smtp' };
}

module.exports = { sendMail };
