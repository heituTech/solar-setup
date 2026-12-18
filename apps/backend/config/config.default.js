'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const services = {
  identity: process.env.IDENTITY_URL || 'http://127.0.0.1:7101',
  sales: process.env.SALES_URL || 'http://127.0.0.1:7102',
  delivery: process.env.DELIVERY_URL || 'http://127.0.0.1:7103',
  finance: process.env.FINANCE_URL || 'http://127.0.0.1:7104',
};

function keyFromEnv(name) {
  const value = process.env[name];
  if (!value) return null;
  return value.replace(/\\n/g, '\n');
}

module.exports = () => ({
  keys: process.env.APP_KEYS || 'solar-erp-local-key',
  security: { csrf: { enable: false } },
  // 文件服务走 base64 JSON 上传，放宽 body 限制
  bodyParser: { jsonLimit: '25mb' },
  middleware: ['requestId', 'errorHandler', 'cors', 'costVisibility'],
  cluster: {
    listen: {
      port: Number(process.env.PORT || 7200),
      hostname: process.env.BIND_HOST || '127.0.0.1',
    },
  },
  logger: { level: process.env.LOG_LEVEL || 'INFO', disableConsoleAfterReady: false },
  serviceName: process.env.SERVICE_NAME || 'erp',
  internal: { secret: process.env.INTERNAL_SERVICE_SECRET || '', services },
  jwt: {
    privateKey: keyFromEnv('JWT_PRIVATE_KEY'),
    publicKey: keyFromEnv('JWT_PUBLIC_KEY'),
    expiresIn: process.env.JWT_EXPIRES_IN || '12h',
  },
  erp: {
    captchaEnabled: process.env.CAPTCHA_ENABLED === 'true',
    uploadDir: path.join(__dirname, '..', process.env.UPLOAD_DIR || 'storage/files'),
    notify: {
      wecom: process.env.WECOM_WEBHOOK || '',
      feishu: process.env.FEISHU_WEBHOOK || '',
    },
  },
});
