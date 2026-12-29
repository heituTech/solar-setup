'use strict';

// project 域公共门面（facade）。
// 外部域应只 require 本文件，不要直接 require project 内部文件（如
// ../project/commission-service），以便将来把 project 拆成独立服务时，
// 只需替换这一个入口的实现，调用方代码无需改动。
//
// 内部文件之间仍可互相 require（无循环风险），本门面只面向域外消费者。

const service = require('./service');
const commissionService = require('./commission-service');
const prospectService = require('./prospect-service');
const refundService = require('./refund-service');
const transferService = require('./transfer-service');
const unboundProjectService = require('./unbound-project-service');
const prospectCommissionService = require('./prospect-commission-service');
const settlementRules = require('./settlement-rules');
const leadProspectStats = require('./lead-prospect-stats');

module.exports = {
  // 主服务（两个名字等价，兼容现有命名习惯）
  service,
  projectService: service,
  // 子域服务
  commissionService,
  prospectService,
  refundService,
  transferService,
  unboundProjectService,
  prospectCommissionService,
  settlementRules,
  leadProspectStats,
};
