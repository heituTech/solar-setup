'use strict';

// 生产环境（EGG_SERVER_ENV=prod，egg-scripts 默认）专用覆盖。
// 容器内必须监听所有网卡，否则 Nginx 反代无法连接。
module.exports = () => ({
  cluster: {
    listen: {
      port: Number(process.env.PORT || 7200),
      hostname: process.env.BIND_HOST || '0.0.0.0',
    },
  },
  logger: {
    level: process.env.LOG_LEVEL || 'INFO',
    // 容器内需要持续输出日志到 stdout，交由 Docker 收集
    disableConsoleAfterReady: false,
  },
});
