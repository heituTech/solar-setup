'use strict';

/**
 * 邮件发送：优先使用阿里邮箱 OAuth 接口，其次 SMTP；本地可用 MAIL_DEV_MODE=true 输出到日志。
 */

const { fail } = require('./http');

const ALI_BASE = 'https://alimail-cn.aliyuncs.com';
let tokenCache = { token: null, expiresAt: 0 };
let transporter = null;

function devMode() {
  return String(process.env.MAIL_DEV_MODE || '').toLowerCase() === 'true';
}

/**
 * 测试/UAT 环境邮件改投地址：配置后所有外发邮件统一发送到该地址，
 * 避免测试流程触达真实客户或员工；生产环境留空即保持原收件人不变。
 */
function redirectRecipient() {
  return String(process.env.MAIL_REDIRECT_TO || '').trim() || null;
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function aliConfigured() {
  return Boolean(process.env.ALI_MAIL_APP_ID && process.env.ALI_MAIL_APP_SECRET && process.env.ALI_MAIL_SENDER);
}

async function aliToken() {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt) return tokenCache.token;
  const response = await fetch(`${ALI_BASE}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials'
      + `&client_id=${encodeURIComponent(process.env.ALI_MAIL_APP_ID)}`
      + `&client_secret=${encodeURIComponent(process.env.ALI_MAIL_APP_SECRET)}`,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || !data.access_token) {
    throw new Error(`alimail token failed: ${data ? JSON.stringify(data) : `HTTP ${response.status}`}`);
  }
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 7200) * 1000 - 60000,
  };
  return tokenCache.token;
}

async function sendViaAliMail({ to, subject, text, html }) {
  const token = await aliToken();
  const sender = process.env.ALI_MAIL_SENDER;
  const created = await fetch(`${ALI_BASE}/v2/users/${encodeURIComponent(sender)}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      message: {
        subject,
        from: { email: sender, name: 'Solar ERP' },
        toRecipients: [{ email: to }],
        body: { bodyText: text, bodyHtml: html || `<p>${text || ''}</p>` },
      },
    }),
  }).then((response) => response.json().catch(() => null));
  const draftId = created && created.message && created.message.id;
  if (!draftId) throw new Error(`alimail create draft failed: ${JSON.stringify(created)}`);
  const sent = await fetch(
    `${ALI_BASE}/v2/users/${encodeURIComponent(sender)}/messages/${encodeURIComponent(draftId)}/send`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ saveToSentItems: true }),
    }
  );
  if (!sent.ok) throw new Error(`alimail send failed: HTTP ${sent.status}`);
}

function getTransporter() {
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
  let actualTo = to;
  let actualSubject = subject;
  let actualText = text;
  let actualHtml = html;
  const redirect = redirectRecipient();
  if (redirect) {
    const originalTo = Array.isArray(to) ? to.join(', ') : String(to || '');
    actualTo = redirect;
    actualSubject = `[UAT] ${subject || ''}`;
    actualText = `【测试环境邮件重定向】本邮件原收件人为 ${originalTo || '(空)'}，`
      + `现统一改投至 ${redirect}，请勿按正式邮件理解或回复。\n\n${text || ''}`;
    actualHtml = `<div style="margin:0 0 12px;padding:8px 12px;border-left:4px solid #e6a23c;`
      + `background:#fdf6ec;color:#9c6a19;font-size:13px;line-height:1.6">`
      + `【测试环境邮件重定向】本邮件原收件人为 ${escapeHtml(originalTo || '(空)')}，`
      + `现统一改投至 ${escapeHtml(redirect)}，请勿按正式邮件理解或回复。</div>`
      + (html || `<p>${escapeHtml(text || '').replace(/\n/g, '<br>')}</p>`);
  }
  if (devMode()) {
    console.log(`[mail:dev] to=${actualTo}${redirect ? ` (redirected from ${to})` : ''} subject=${actualSubject}\n${actualText || actualHtml || ''}`);
    return { dev: true, redirected: redirect || undefined };
  }
  try {
    if (aliConfigured()) {
      await sendViaAliMail({ to: actualTo, subject: actualSubject, text: actualText, html: actualHtml });
      return { provider: 'alimail', redirected: redirect || undefined };
    }
    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
      const info = await getTransporter().sendMail({
        from: process.env.MAIL_FROM || process.env.SMTP_USER,
        to: actualTo,
        subject: actualSubject,
        text: actualText,
        html: actualHtml,
      });
      return { provider: 'smtp', messageId: info.messageId, redirected: redirect || undefined };
    }
    fail('mail_not_configured', 503);
  } catch (error) {
    if (error && error.status === 503) throw error;
    console.error('[mail] send failed:', error.message);
    fail('mail_send_failed', 502);
  }
}

module.exports = { sendMail };
