'use strict';

/**
 * 数据权限：
 *   - 管理员：全部数据
 *   - 店长 / 门店店员：仅本门店（店长负责本店财务、审批与交付全流程）
 *   - 公司财务 / 公司仓库：跨全部门店（不绑定 store_id）
 *   - 电气 / 结构工程师：仅指派给自己的项目（surveyor_id）
 *   - 施工队长：仅分配给自己的项目（captain_user_id）
 */

const STORE_ROLES = ['store_manager', 'store_clerk'];
const COMPANY_ROLES = ['finance', 'warehouse'];
const ENGINEER_ROLES = ['electrical_engineer', 'structural_engineer'];

const isAdmin = (user) => user.role === 'admin';
const isStoreRole = (user) => STORE_ROLES.includes(user.role);
const isCompanyRole = (user) => COMPANY_ROLES.includes(user.role);
const isEngineer = (user) => ENGINEER_ROLES.includes(user.role);
const isCaptain = (user) => user.role === 'construction_captain';

/** 门店级过滤条件，返回 { sql, params }，sql 为空串表示不限制。 */
function storeFilter(user, column = 'store_id') {
  if (isStoreRole(user)) return { sql: `${column} = ?`, params: [user.store_id] };
  return { sql: '', params: [] };
}

function assertStore(user, storeId) {
  if (isStoreRole(user) && Number(storeId) !== Number(user.store_id)) {
    const error = new Error('store_forbidden');
    error.status = 403;
    throw error;
  }
}

/** 项目级过滤条件（项目表别名默认 p）。 */
function projectFilter(user, alias = 'p') {
  if (isAdmin(user)) return { sql: '', params: [] };
  if (isCompanyRole(user)) return { sql: '', params: [] };
  if (isStoreRole(user)) return { sql: `${alias}.store_id = ?`, params: [user.store_id] };
  if (isEngineer(user)) {
    return {
      sql: `(${alias}.surveyor_id = ? OR EXISTS (SELECT 1 FROM project_engineers pe WHERE pe.project_id = ${alias}.id AND pe.user_id = ?))`,
      params: [user.id, user.id],
    };
  }
  if (isCaptain(user)) return { sql: `${alias}.captain_user_id = ?`, params: [user.id] };
  return { sql: '1 = 0', params: [] };
}

function canAccessProject(user, project) {
  if (!user || !project) return false;
  if (isAdmin(user)) return true;
  if (isCompanyRole(user)) return true;
  if (isStoreRole(user)) return Number(project.store_id) === Number(user.store_id);
  if (isEngineer(user)) {
    if (Number(project.surveyor_id) === Number(user.id)) return true;
    const assigned = Array.isArray(project.engineer_user_ids) ? project.engineer_user_ids : [];
    return assigned.map(Number).includes(Number(user.id));
  }
  if (isCaptain(user)) return Number(project.captain_user_id) === Number(user.id);
  return false;
}

function assertProject(user, project) {
  if (!canAccessProject(user, project)) {
    const error = new Error('project_forbidden');
    error.status = 403;
    error.details = {
      role: user && user.role, user_id: user && user.id,
      project_id: project && project.id, store_id: project && project.store_id,
      surveyor_id: project && project.surveyor_id, captain_user_id: project && project.captain_user_id,
    };
    throw error;
  }
}

/**
 * 线索级读权限（线索表别名默认 l）：
 *   - 管理员：全部
 *   - 店长 / 门店店员：本门店全部线索（读＝同店全量，2026-12-25 与线上 test.sales 实测口径核对一致）
 *   - 其他角色：不可见
 * 注意：店员「仅本人」是写口径（assertLeadWritable：owner_user_id=本人），不是列表读口径；
 * 若业务裁决读也要仅本人，在此对 store_clerk 增加 owner 过滤并保留公海 owner IS NULL 可见性。
 */
function leadFilter(user, alias = 'l') {
  if (isAdmin(user)) return { sql: '', params: [] };
  if (isStoreRole(user)) return { sql: `${alias}.store_id = ?`, params: [user.store_id] };
  return { sql: '1 = 0', params: [] };
}

function canAccessLead(user, lead) {
  if (!user || !lead) return false;
  if (isAdmin(user)) return true;
  if (isStoreRole(user)) return Number(lead.store_id) === Number(user.store_id);
  return false;
}

function assertLead(user, lead) {
  if (!canAccessLead(user, lead)) {
    const error = new Error('lead_forbidden');
    error.status = 403;
    error.details = {
      role: user && user.role, user_id: user && user.id,
      lead_id: lead && lead.id, store_id: lead && lead.store_id,
      owner_user_id: lead && lead.owner_user_id,
    };
    throw error;
  }
}

/** 线索写权限：店员仅本人名下，店长本店，管理员全部。 */
function canWriteLead(user, lead) {
  if (!user || !lead) return false;
  if (isAdmin(user)) return true;
  if (user.role === 'store_manager') return Number(lead.store_id) === Number(user.store_id);
  if (user.role === 'store_clerk') {
    return Number(lead.store_id) === Number(user.store_id)
      && Number(lead.owner_user_id) === Number(user.id);
  }
  return false;
}

function assertLeadWritable(user, lead) {
  if (!canWriteLead(user, lead)) {
    const error = new Error('lead_write_forbidden');
    error.status = 403;
    error.details = {
      role: user && user.role, user_id: user && user.id,
      lead_id: lead && lead.id, store_id: lead && lead.store_id,
      owner_user_id: lead && lead.owner_user_id,
    };
    throw error;
  }
}

/**
 * 商机数据权限与线索一致：店长/店员同店可读全部商机（读＝同店全量），
 * 店员仅本人 owner 可写（assertProspectWritable）；移交另走 transfer 服务。
 */
function prospectFilter(user, alias = 'pr') {
  if (isAdmin(user)) return { sql: '', params: [] };
  if (isStoreRole(user)) return { sql: `${alias}.store_id = ?`, params: [user.store_id] };
  return { sql: '1 = 0', params: [] };
}

function canAccessProspect(user, prospect) {
  if (!user || !prospect) return false;
  if (isAdmin(user)) return true;
  if (isStoreRole(user)) return Number(prospect.store_id) === Number(user.store_id);
  return false;
}

function canWriteProspect(user, prospect) {
  if (!user || !prospect) return false;
  if (isAdmin(user)) return true;
  if (user.role === 'store_manager') return Number(prospect.store_id) === Number(user.store_id);
  if (user.role === 'store_clerk') {
    return Number(prospect.store_id) === Number(user.store_id)
      && Number(prospect.owner_user_id) === Number(user.id);
  }
  return false;
}

function assertProspectWritable(user, prospect) {
  if (!canWriteProspect(user, prospect)) {
    const error = new Error('prospect_write_forbidden');
    error.status = 403;
    error.details = {
      role: user && user.role, user_id: user && user.id,
      prospect_id: prospect && prospect.id,
      store_id: prospect && prospect.store_id,
      owner_user_id: prospect && prospect.owner_user_id,
    };
    throw error;
  }
}

module.exports = {
  STORE_ROLES, COMPANY_ROLES, ENGINEER_ROLES,
  isAdmin, isStoreRole, isCompanyRole, isEngineer, isCaptain,
  storeFilter, assertStore, projectFilter, canAccessProject, assertProject,
  leadFilter, canAccessLead, assertLead, canWriteLead, assertLeadWritable,
  prospectFilter, canAccessProspect, canWriteProspect, assertProspectWritable,
};
