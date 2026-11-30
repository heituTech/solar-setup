'use strict';

/**
 * 邮件发送。生产使用 SMTP；本地可用 MAIL_DEV_MODE=true 输出到日志。
 */

const { fail } = require('./http');

let transporter = null;

function devMode() {
  return String(process.env.MAIL_DEV_MODE || '').toLowerCase() === 'true';
}

function getTransporter() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    fail('mail_not_configured', 503);
  }
  if (!transporter) {
    const nodemailer = require('nodemailer');
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 465),
      secure: String(process.env.SMTP_SECURE || 'true').toLowerCase() === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

async function sendMail({ to, subject, text, html }) {
  if (devMode()) {
    console.log(`[mail:dev] to=${to} subject=${subject}\n${text || html || ''}`);
    return { dev: true };
  }
  try {
    const info = await getTransporter().sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to,
      subject,
      text,
      html,
    });
    return { messageId: info.messageId };
  } catch (error) {
    console.error('[mail] send failed:', error.message);
    fail('mail_send_failed', 502);
  }
}

module.exports = { sendMail };
