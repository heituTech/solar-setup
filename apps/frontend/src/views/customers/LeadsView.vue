<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import { LEAD_STATUS, LEAD_STATUS_TYPE, leadInfoReady, leadMissingInfo } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';
import PhoneInput from '@/components/PhoneInput.vue';
import { QUIZ_ITEMS } from '@/constants/quiz';

const auth = useAuthStore();
const tableRef = ref(null);
const filters = reactive({
  keyword: '', status: '', owner_user_id: '', claim_stage: '', source: '', unassigned: false,
  convertible: false,
});
const owners = ref([]);
const stores = ref([]);

const CLAIM_STAGE_OPTIONS = [
  { value: 'manager', label: '待店长认领' },
  { value: 'clerk', label: '待店员认领' },
  { value: 'claimed', label: '已分配' },
];
const SOURCE_OPTIONS = [
  { value: 'store_visit', label: '门店访问' },
  { value: 'online', label: '互联网获客' },
  { value: 'referral', label: '转介绍' },
];
// 兼容历史线索来源展示
const LEGACY_SOURCE_LABELS = { field: '地推', other: '其他', public_pool: '公共线索池' };
// 客户意愿问卷：5 个维度单选计分，每项 0-20 分，总分 100，自动输出 A/B/C/D 等级
const sourceLabel = (value) => {
  const current = SOURCE_OPTIONS.find((item) => item.value === value);
  if (current) return t(current.label);
  return LEGACY_SOURCE_LABELS[value] ? t(LEGACY_SOURCE_LABELS[value]) : (value || '-');
};
const claimStageOf = (row) => row?.claim_stage || (row?.owner_user_id ? 'claimed' : 'clerk');
const claimStageLabel = (row) => {
  const stage = claimStageOf(row);
  return t((CLAIM_STAGE_OPTIONS.find((item) => item.value === stage) || {}).label || stage);
};
const claimStageType = (row) => ({ manager: 'warning', clerk: 'info', claimed: 'success' }[claimStageOf(row)] || 'info');

const dialog = ref(false);
const editingId = ref(null);
// 打开编辑弹窗时该线索是否仍无负责人：决定弹窗内是否展示「线索负责人（分配）」。
// 必须用独立标记，不能用 !form.owner_user_id 做 v-if，否则选中负责人的瞬间整个下拉项会被卸载。
const ownerAssignable = ref(false);
const saving = ref(false);
const form = ref({});
const contactInfoType = ref('customer');
const matchedCustomer = ref(null);
const customerNoMatch = ref(false);
let customerSearchSeq = 0;

// 录线索时实时检查疑似重复线索/客户档案（仅提醒，不阻止保存）
const duplicateLeads = ref([]);
const duplicateCustomers = ref([]);
let duplicateTimer = null;
let duplicateSeq = 0;

function scheduleDuplicateCheck() {
  clearTimeout(duplicateTimer);
  duplicateTimer = setTimeout(() => { checkDuplicateLeads(); }, 450);
}

async function checkDuplicateLeads() {
  if (!dialog.value) { duplicateLeads.value = []; duplicateCustomers.value = []; return []; }
  const phone = String(form.value.phone || '').trim();
  const contactName = String(form.value.contact_name || '').trim();
  const telegram = String(form.value.telegram || '').trim();
  const whatsapp = String(form.value.whatsapp || '').trim();
  const wechat = String(form.value.wechat || '').trim();
  if (!phone && !contactName && !telegram && !whatsapp && !wechat) {
    duplicateLeads.value = []; duplicateCustomers.value = []; return [];
  }
  const seq = ++duplicateSeq;
  const params = new URLSearchParams();
  if (phone) params.set('phone', phone);
  if (contactName) params.set('contact_name', contactName);
  if (telegram) params.set('telegram', telegram);
  if (whatsapp) params.set('whatsapp', whatsapp);
  if (wechat) params.set('wechat', wechat);
  if (form.value.store_id) params.set('store_id', form.value.store_id);
  if (editingId.value) params.set('exclude_id', editingId.value);
  try {
    const data = await get(`/project/leads/check-duplicate?${params.toString()}`);
    if (seq !== duplicateSeq) return duplicateLeads.value;
    duplicateLeads.value = data.items || [];
    duplicateCustomers.value = data.customers || [];
  } catch {
    if (seq === duplicateSeq) { duplicateLeads.value = []; duplicateCustomers.value = []; }
  }
  return duplicateLeads.value;
}

watch(
  () => [
    dialog.value, form.value?.phone, form.value?.contact_name, form.value?.store_id, editingId.value,
    form.value?.telegram, form.value?.whatsapp, form.value?.wechat,
  ],
  ([open]) => {
    if (!open) {
      clearTimeout(duplicateTimer);
      duplicateLeads.value = [];
      duplicateCustomers.value = [];
      return;
    }
    scheduleDuplicateCheck();
  },
);

const drawer = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const followup = reactive({ content: '', status: '', next_follow_at: '' });
const followupSaving = ref(false);

// 转商机问卷：商机等级的分数来源
const prospectDialog = ref(false);
const prospectSaving = ref(false);
const prospectTarget = ref(null);
const prospectForm = reactive({
  expected_amount: 0,
  quiz_willingness: null,
  quiz_requirement: null,
  quiz_budget: null,
  quiz_timeline: null,
  quiz_authority: null,
});
const prospectQuizAnswered = computed(() => QUIZ_ITEMS.every((item) => prospectForm[item.key] !== null
  && prospectForm[item.key] !== undefined && prospectForm[item.key] !== ''));
const prospectQuizTotal = computed(() => QUIZ_ITEMS.reduce(
  (sum, item) => sum + (Number(prospectForm[item.key]) || 0), 0,
));

// 线索初始状态只有「未分配（无负责人/在认领池）」与「已分配（已有负责人）」；
// 历史枚举 new(新建) 已由迁移 130 归一，不再作为可选项，避免与未分配语义重复。
const STATUS_OPTIONS = [
  { value: 'unassigned', label: '未分配' },
  { value: 'assigned', label: '已分配' },
  { value: 'contacted', label: '已联系' },
  { value: 'qualified', label: '已合格' },
  { value: 'disqualified', label: '不合格' },
  { value: 'lost_lead', label: '流失线索' },
];
const FOLLOWUP_STATUS_OPTIONS = STATUS_OPTIONS.filter(
  (item) => !['qualified', 'disqualified', 'lost_lead'].includes(item.value),
);
const REFERRER_RELATIONSHIP_OPTIONS = [
  '亲属', '朋友', '同事', '邻居', '商业伙伴', '老客户', '其他',
];

const statusLabel = (value) => t(LEAD_STATUS[value] || value || '-');
const statusType = (value) => LEAD_STATUS_TYPE[value] || 'info';
// 同店可读；店员仅本人名下可写
const canWriteRow = (row) => auth.isAdmin || auth.role === 'store_manager'
  || (auth.role === 'store_clerk' && Number(row.owner_user_id) === Number(auth.user?.id));
// 详情抽屉：该线索存在待审批的转化申请时，隐藏 Convert 按钮并展示审批中状态
const pendingConversionRequest = computed(() => {
  const cr = detail.value?.conversion_request;
  return cr && cr.status === 'pending' ? cr : null;
});
const ownersForStore = (storeId) => owners.value.filter(
  (owner) => !storeId || Number(owner.store_id) === Number(storeId),
);

// 线索移交：默认 admin/店长可调用，其他角色由后端权限页按权限码授权
const LEAD_TRANSFER_PERMISSION = 'api:POST /pv/api/erp/project/leads/:id/transfer';
const canTransfer = computed(() => auth.isAdmin || auth.role === 'store_manager'
  || auth.canApi(LEAD_TRANSFER_PERMISSION));
const TRANSFER_ERROR_TEXT = {
  transfer_forbidden: '无移交权限',
  store_forbidden: '不能跨门店移交',
  transfer_same_owner: '目标归属人与当前归属人相同',
  transfer_request_pending: '已有待审批的移交申请，请勿重复提交',
  transfer_target_not_found: '移交目标用户不存在',
  invalid_transfer_target: '移交目标无效（需为本店在职销售）',
  transfer_without_owner: '该线索尚无归属人，请使用「分配」',
};

const transferDialog = ref(false);
const transferSaving = ref(false);
const transferTarget = ref(null);
const transferForm = reactive({ to_user_id: null, reason: '' });

function openTransfer(row) {
  transferTarget.value = row;
  transferForm.to_user_id = null;
  transferForm.reason = '';
  transferDialog.value = true;
}

async function submitTransfer() {
  const row = transferTarget.value;
  if (!row) return;
  if (!transferForm.to_user_id) return ElMessage.warning(t('请选择新的归属人'));
  transferSaving.value = true;
  try {
    const result = await post(`/project/leads/${row.id}/transfer`, {
      to_user_id: transferForm.to_user_id,
      reason: transferForm.reason || undefined,
    });
    transferDialog.value = false;
    if (result?.approval_required) {
      ElMessage.warning(result.message || t('该移交需系统管理员审批'));
    } else {
      ElMessage.success(t('移交成功'));
    }
    await load();
    if (drawer.value && detail.value?.lead?.id === row.id) {
      try { await refreshDetail(); } catch { /* 详情刷新失败不阻塞 */ }
    }
  } catch (error) {
    ElMessage.error(TRANSFER_ERROR_TEXT[error.code] || error.message || t('移交失败'));
  } finally {
    transferSaving.value = false;
  }
}

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: filters.keyword });
  if (filters.status) params.set('status', filters.status);
  if (filters.owner_user_id) params.set('owner_user_id', filters.owner_user_id);
  if (filters.claim_stage) params.set('claim_stage', filters.claim_stage);
  if (filters.source) params.set('source', filters.source);
  if (filters.unassigned) params.set('unassigned', '1');
  if (filters.convertible) params.set('convertible', '1');
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/leads?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }

function customerInfoComplete(value = form.value) {
  return Boolean(String(value.contact_name || '').trim())
    && [value.phone, value.telegram, value.whatsapp, value.wechat]
      .some((item) => Boolean(String(item || '').trim()));
}

function referrerInfoComplete(value = form.value) {
  return ['referrer_name', 'referrer_contact', 'referrer_relationship']
    .every((key) => Boolean(String(value[key] || '').trim()));
}

function resetForm(row) {
  const hasCustomer = customerInfoComplete(row || {});
  const hasReferrer = referrerInfoComplete(row || {});
  contactInfoType.value = row?.id ? (hasCustomer || !hasReferrer ? 'customer' : 'referrer') : 'customer';
  form.value = {
    customer_id: row?.customer_id || null,
    sync_customer_profile: row ? false : !auth.isAdmin,
    contact_name: row?.contact_name || '',
    phone: row?.phone || '',
    telegram: row?.telegram || '',
    whatsapp: row?.whatsapp || '',
    wechat: row?.wechat || '',
    referrer_name: row?.referrer_name || '',
    referrer_contact: row?.referrer_contact || '',
    referrer_relationship: row?.referrer_relationship || '',
    intent: row?.intent || '',
    status: row?.status || '',
    store_id: row?.store_id || (auth.isAdmin ? null : auth.user?.store_id || null),
    source: row?.source || 'store_visit',
    owner_user_id: row?.owner_user_id ?? null,
    remark: row?.remark || '',
  };
  matchedCustomer.value = row?.customer_id
    ? { id: row.customer_id, code: row.customer_code, value: row.contact_name, phone: row.phone }
    : null;
  customerNoMatch.value = false;
}

/** 客户名称输入时实时检索客户主表（沿用现有数据权限：店员仅本人创建、店长本店、管理员全部）。 */
async function searchCustomers(queryString, cb) {
  const keyword = String(queryString || '').trim();
  const seq = ++customerSearchSeq;
  if (!keyword) {
    customerNoMatch.value = false;
    return cb([]);
  }
  try {
    const params = new URLSearchParams({ page: 1, page_size: 10, keyword });
    const data = await get(`/project/customers?${params.toString()}`);
    if (seq !== customerSearchSeq) return;
    const items = (data.items || []).map((item) => ({
      value: item.name,
      id: item.id,
      code: item.code,
      phone: item.phone,
      telegram: item.telegram,
      whatsapp: item.whatsapp,
      wechat: item.wechat,
      email: item.email,
      address: item.address,
    }));
    customerNoMatch.value = items.length === 0;
    cb(items);
    // 输入名称与客户主表完全一致时自动回填并关联
    const exact = items.find((item) => item.value === keyword);
    if (exact && !form.value.customer_id) onCustomerSelect(exact);
  } catch (error) {
    if (seq !== customerSearchSeq) return;
    customerNoMatch.value = false;
    cb([]);
  }
}

function onCustomerSelect(item) {
  matchedCustomer.value = item;
  customerNoMatch.value = false;
  form.value.customer_id = item.id;
  // 选中已有客户后，用客户主档信息自动填充线索表单
  form.value.contact_name = item.value;
  form.value.phone = item.phone || '';
  form.value.telegram = item.telegram || '';
  form.value.whatsapp = item.whatsapp || '';
  form.value.wechat = item.wechat || '';
}

function onCustomerInput(value) {
  if (matchedCustomer.value && value !== matchedCustomer.value.value) {
    matchedCustomer.value = null;
    form.value.customer_id = null;
  }
  if (!String(value || '').trim()) customerNoMatch.value = false;
}

function onStoreChange() {
  // 管理员更换门店后原负责人失效，线索回到新门店的店员认领池
  form.value.owner_user_id = null;
}

function onContactTypeChange(type) {
  if (editingId.value) return;
  if (type === 'customer') {
    form.value.referrer_name = '';
    form.value.referrer_contact = '';
    form.value.referrer_relationship = '';
    return;
  }
  form.value.contact_name = '';
  form.value.phone = '';
  form.value.telegram = '';
  form.value.whatsapp = '';
  form.value.wechat = '';
  form.value.customer_id = null;
  form.value.sync_customer_profile = false;
  matchedCustomer.value = null;
  customerNoMatch.value = false;
}

function openCreate() {
  editingId.value = null;
  ownerAssignable.value = false;
  resetForm(null);
  dialog.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  ownerAssignable.value = !row.owner_user_id;
  resetForm(row);
  dialog.value = true;
}

/** 分配下拉选中/清空负责人后联动状态：选中且状态仍为分配前口径时自动转为「已分配」；
 *  清空（仅可能发生在自动联动为已分配后）回到「未分配」，避免出现无负责人但状态已分配的矛盾。 */
function onOwnerAssignChange(value) {
  if (value) {
    if (['', 'unassigned'].includes(form.value.status)) {
      form.value.status = 'assigned';
    }
  } else if (form.value.status === 'assigned') {
    form.value.status = 'unassigned';
  }
}

async function save() {
  const customerComplete = customerInfoComplete();
  const referrerComplete = referrerInfoComplete();
  if (editingId.value) {
    if (!customerComplete && !referrerComplete) {
      return ElMessage.warning(t('请至少填写一组齐全的客户信息或中间人信息'));
    }
  } else if (contactInfoType.value === 'customer') {
    if (!String(form.value.contact_name || '').trim()) return ElMessage.warning(t('请填写客户名称'));
    if (!customerComplete) return ElMessage.warning(t('请至少填写电话、Telegram、WhatsApp、WeChat 中的一项'));
  } else {
    if (!String(form.value.referrer_name || '').trim()) return ElMessage.warning(t('请填写中间人姓名'));
    if (!String(form.value.referrer_contact || '').trim()) return ElMessage.warning(t('请填写中间人联系方式'));
    if (!String(form.value.referrer_relationship || '').trim()) {
      return ElMessage.warning(t('请选择或填写与客户关系'));
    }
  }
  if (auth.isAdmin && !form.value.store_id) return ElMessage.warning(t('请选择门店'));
  saving.value = true;
  try {
    const duplicates = await checkDuplicateLeads();
    const matchedCustomers = duplicateCustomers.value;
    if (duplicates.length || matchedCustomers.length) {
      const summary = [
        duplicates.length ? t('{count} 条疑似重复线索', { count: duplicates.length }) : '',
        matchedCustomers.length ? t('{count} 个已有客户档案', { count: matchedCustomers.length }) : '',
      ].filter(Boolean).join(t('、'));
      try {
        await ElMessageBox.confirm(
          t('系统检测到{summary}，重复录入可能造成客户数据冲突，是否仍要保存？', { summary }),
          t('重复线索提醒'),
          { confirmButtonText: t('仍然保存'), cancelButtonText: t('取消'), type: 'warning' },
        );
      } catch {
        saving.value = false;
        return;
      }
    }
    const payload = { ...form.value };
    // 客户端兜底：无主线索选定负责人即「分配」，不能把未分配状态一起提交回后端
    if (editingId.value && ownerAssignable.value && payload.owner_user_id
      && ['', 'unassigned'].includes(payload.status || '')) {
      payload.status = 'assigned';
    }
    if (!editingId.value) {
      if (contactInfoType.value === 'customer') {
        delete payload.referrer_name;
        delete payload.referrer_contact;
        delete payload.referrer_relationship;
      } else {
        delete payload.contact_name;
        delete payload.phone;
        delete payload.telegram;
        delete payload.whatsapp;
        delete payload.wechat;
        delete payload.customer_id;
        delete payload.sync_customer_profile;
      }
    }
    // 线索提供人字段已下线：不再由前端提交 provider_user_id，后端默认记为创建人
    delete payload.provider_user_id;
    if (editingId.value) delete payload.sync_customer_profile;
    if (editingId.value) await patch(`/project/leads/${editingId.value}`, payload);
    else await post('/project/leads', payload);
    ElMessage.success(t('已保存'));
    dialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(
      error.code === 'lead_duplicate' ? t('该门店已存在相同电话的线索')
        : error.code === 'lead_transfer_forbidden' ? t('线索不支持移交，已有负责人不可变更')
          : error.code === 'lead_contact_info_required' ? t('请至少填写一组齐全的客户信息或中间人信息')
            : (error.message || t('保存失败')),
    );
  } finally {
    saving.value = false;
  }
}

async function claim(row) {
  const isManager = auth.role === 'store_manager';
  try {
    await ElMessageBox.confirm(
      isManager
        ? t('确认认领线索「{name}」？认领后将流转给本店店员认领。', { name: row.contact_name })
        : t('确认提交认领申请「{name}」？需店长审批通过后完成归属。', { name: row.contact_name }),
      isManager ? t('认领线索') : t('申请认领线索'),
      { confirmButtonText: isManager ? t('确认认领') : t('提交申请'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    const result = await post(`/project/leads/${row.id}/claim`);
    ElMessage.success(result?.status === 'pending' ? t('认领申请已提交，等待店长审批') : t('认领成功'));
    await load();
  } catch (error) {
    if (error.code === 'lead_claim_pending') {
      ElMessage.error(t('该线索已有待审批的认领申请'));
    } else {
      ElMessage.error(
        error.code === 'lead_already_claimed' ? t('该线索已被其他销售认领') : (error.message || t('认领失败')),
      );
    }
  }
}

// 正在自动补置 qualified 的线索 id（Convert 按钮 loading，防重复点击）
const qualifyingId = ref(null);

async function qualifyLead(row) {
  if (!leadInfoReady(row)) {
    const missing = leadMissingInfo(row).map((item) => t(item)).join('、');
    ElMessage.warning(t('线索信息未达到转商机要求：{missing}', { missing: missing || t('请先完善线索信息') }));
    return;
  }
  // 已有待审批转化申请：禁止重复打开问卷（后端同样以 409 conversion_request_pending 兜底）
  if (row.pending_conversion_id) {
    ElMessage.warning(t('转化申请已提交，等待店长/管理员审批'));
    return;
  }
  // 资料已齐全但状态尚未手动置为「已合格」：点 Convert 本身即合格判定，先补状态再打开转化问卷。
  // 后端 /qualify 仍保留 qualified 硬门禁；PATCH 会写审计日志，状态推进可追溯。
  if (row.status !== 'qualified') {
    qualifyingId.value = row.id;
    try {
      await patch(`/project/leads/${row.id}`, { status: 'qualified' });
      row.status = 'qualified';
      if (detail.value?.lead && Number(detail.value.lead.id) === Number(row.id)) {
        detail.value.lead.status = 'qualified';
      }
    } catch (error) {
      ElMessage.error(
        error.code === 'lead_owner_required' ? t('合格线索必须已有负责人')
          : (error.message || t('操作失败')),
      );
      return;
    } finally {
      qualifyingId.value = null;
    }
  }
  prospectTarget.value = row;
  prospectForm.expected_amount = 0;
  for (const item of QUIZ_ITEMS) prospectForm[item.key] = null;
  prospectDialog.value = true;
}

async function submitQualify() {
  if (!prospectQuizAnswered.value) {
    return ElMessage.warning(t('请完成全部 5 个问卷问题'));
  }
  prospectSaving.value = true;
  try {
    const payload = {
      expected_amount: prospectForm.expected_amount,
      quiz_willingness: prospectForm.quiz_willingness,
      quiz_requirement: prospectForm.quiz_requirement,
      quiz_budget: prospectForm.quiz_budget,
      quiz_timeline: prospectForm.quiz_timeline,
      quiz_authority: prospectForm.quiz_authority,
    };
    const prospect = await post(`/project/leads/${prospectTarget.value.id}/qualify`, payload);
    if (prospect && prospect.conversion_approval_required) {
      prospectDialog.value = false;
      await ElMessageBox.alert(
        t('转化申请 {no} 已提交，等待店长或管理员审批；审批通过后将自动创建商机。', {
          no: prospect.request_no || '',
        }),
        t('转化审批中'),
        { confirmButtonText: t('我知道了'), type: 'success' },
      );
      await load();
      return;
    }
    if (prospect && prospect.requires_approval) {
      prospectDialog.value = false;
      await ElMessageBox.alert(
        prospect.new_approval
          ? t('该客户已有未成交商机 {no}，已向店长提交新增商机审批申请，请等待店长审批后重试。', {
            no: prospect.duplicate_prospect_no,
          })
          : t('该客户已有未成交商机 {no}，新增商机审批正在等待店长处理，请审批通过后重试。', {
            no: prospect.duplicate_prospect_no,
          }),
        t('需店长审批'),
        { confirmButtonText: t('我知道了'), type: 'warning' },
      );
      await load();
      return;
    }
    ElMessage.success(t('已转为商机 {no}，商机等级：{level}', {
      no: prospect.prospect_no, level: prospect.level_name || t('未评级'),
    }));
    prospectDialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(
      error.code === 'prospect_exists' ? t('该线索已转为商机')
        : error.code === 'lead_not_qualified' ? t('请先将线索状态设为已合格')
          : error.code === 'lead_info_incomplete' ? t('线索信息不完整：客户信息或中间人信息至少一组齐全，并完善意向描述和负责人')
            : error.code === 'prospect_quiz_required' ? t('请完成全部 5 个问卷问题')
              : error.code === 'duplicate_prospect_rejected' ? t('该线索已被店长判定为重复商机，不能转商机')
              : error.code === 'conversion_request_pending' ? t('该线索已有待审批的转化申请，请勿重复提交')
                : error.code === 'conversion_blocked_by_arbitration' ? t('转化申请被重复商机仲裁阻塞，请先处理重复机会仲裁')
                : (error.message || t('操作失败')),
    );
  } finally {
    prospectSaving.value = false;
  }
}

const syncingId = ref(null);

async function syncCustomer(row) {
  if (syncingId.value) return;
  syncingId.value = row.id;
  try {
    const result = await post(`/project/leads/${row.id}/sync-customer`);
    const name = result?.customer_name || row.contact_name || '';
    const code = result?.customer_code || '';
    if (result?.action === 'created') {
      ElMessage.success(t('已同步并新建客户档案「{name}」（{code}）', { name, code }));
    } else if (result?.action === 'updated') {
      ElMessage.success(t('已同步客户档案「{name}」（{code}），补齐缺失信息', { name, code }));
    } else {
      ElMessage.success(t('客户档案「{name}」（{code}）信息已完整，无需更新', { name, code }));
    }
    await load();
  } catch (error) {
    ElMessage.error(
      error.code === 'customer_phone_exists'
        ? t('该手机号已存在客户档案，无法新建')
        : (error.message || t('同步失败')),
    );
  } finally {
    syncingId.value = null;
  }
}

async function removeLead(row) {
  try {
    await ElMessageBox.confirm(
      t('确认删除线索「{name}」？删除后不可恢复。', { name: row.contact_name }),
      t('删除线索'),
      { confirmButtonText: t('确认删除'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await del(`/project/leads/${row.id}`);
    ElMessage.success(t('已删除'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('删除失败'));
  }
}

async function openDetail(row) {
  drawer.value = true;
  detailLoading.value = true;
  detail.value = null;
  Object.assign(followup, { content: '', status: '', next_follow_at: '' });
  try {
    detail.value = await get(`/project/leads/${row.id}`);
  } catch (error) {
    drawer.value = false;
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    detailLoading.value = false;
  }
}

async function refreshDetail() {
  if (!detail.value) return;
  detail.value = await get(`/project/leads/${detail.value.lead.id}`);
}

async function addFollowup() {
  if (!String(followup.content || '').trim()) return ElMessage.warning(t('请填写跟进内容'));
  followupSaving.value = true;
  try {
    await post(`/project/leads/${detail.value.lead.id}/followups`, {
      content: followup.content,
      status: followup.status || undefined,
      next_follow_at: followup.next_follow_at || undefined,
    });
    ElMessage.success(t('已添加跟进记录'));
    Object.assign(followup, { content: '', status: '', next_follow_at: '' });
    await refreshDetail();
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    followupSaving.value = false;
  }
}

const arbitrationDialog = ref(false);
const arbitrationTableRef = ref(null);
const arbitrationStatus = ref('pending');

const ARBITRATION_STATUS_LABEL = {
  pending: '待仲裁',
  closed_duplicate: '已判定重复',
  independent: '已判定独立',
};
const arbitrationStatusLabel = (status) => t(ARBITRATION_STATUS_LABEL[status] || status || '-');

function fetchArbitrations({ page, page_size }) {
  const query = new URLSearchParams({ page, page_size, status: arbitrationStatus.value });
  return get(`/project/lead-duplicate-arbitrations?${query.toString()}`);
}

function loadArbitrations() {
  return arbitrationTableRef.value?.reload();
}

function openArbitrations() {
  arbitrationDialog.value = true;
  // 首次打开由 ScrollTable 挂载时自动加载；已挂载则重新查询
  if (arbitrationTableRef.value) arbitrationTableRef.value.reload();
}

async function reviewArbitration(row, decision) {
  const action = decision === 'duplicate' ? t('判定为重复机会并关闭线索') : t('判定为独立机会');
  try {
    await ElMessageBox.confirm(t('确认{action}？', { action }), t('重复机会仲裁'), { type: 'warning' });
  } catch {
    return;
  }
  try {
    await post(`/project/lead-duplicate-arbitrations/${row.id}/${decision === 'duplicate' ? 'close' : 'allow'}`, {});
    ElMessage.success(t('仲裁完成'));
    await loadArbitrations();
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

onMounted(async () => {
  const requests = [get('/project/leads/owners')];
  if (auth.isAdmin) requests.push(get('/master/options'));
  const [ownerData, master] = await Promise.all(requests);
  owners.value = ownerData.items || [];
  stores.value = (master && master.stores) || [];
});
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('线索管理') }}</div>
      <div class="page-actions">
        <el-button v-if="auth.isAdmin || auth.role === 'store_manager'" @click="openArbitrations">
          {{ $t('重复机会仲裁') }}
        </el-button>
        <el-button type="primary" @click="openCreate">+ {{ $t('新增线索') }}</el-button>
      </div>
    </div>

    <div class="filters">
      <el-input
        v-model="filters.keyword"
        :placeholder="$t('线索号 / 联系人 / 电话 / 意向')"
        clearable style="width:250px" @keyup.enter="load"
      />
      <el-select v-model="filters.status" clearable style="width:140px" :placeholder="$t('状态')" @change="load">
        <el-option v-for="item in STATUS_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-select v-model="filters.claim_stage" clearable style="width:150px" :placeholder="$t('认领状态')" @change="load">
        <el-option v-for="item in CLAIM_STAGE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-select v-model="filters.source" clearable style="width:130px" :placeholder="$t('来源')" @change="load">
        <el-option v-for="item in SOURCE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-select v-model="filters.owner_user_id" clearable filterable style="width:160px"
        :placeholder="$t('线索负责人')" @change="load">
        <el-option v-for="owner in owners" :key="owner.id" :value="owner.id" :label="owner.name" />
      </el-select>
      <el-checkbox v-model="filters.unassigned" @change="load">{{ $t('仅看待认领') }}</el-checkbox>
      <el-checkbox v-model="filters.convertible" @change="load">{{ $t('仅看可转商机') }}</el-checkbox>
      <el-button @click="load">{{ $t('查询') }}</el-button>
      <span class="muted" style="font-size:12px">{{ $t('默认隐藏已流失线索，可在状态筛选中选择「流失线索」单独查询；线索流失可直接生效') }}</span>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 300px)">
      <el-table-column prop="lead_no" :label="$t('线索号')" width="150" sortable="custom" />
      <el-table-column prop="contact_name" :label="$t('联系人')" width="120" sortable="custom">
        <template #default="{ row }">
          <el-button link type="primary" @click="openDetail(row)">{{ row.contact_name }}</el-button>
        </template>
      </el-table-column>
      <el-table-column prop="phone" :label="$t('电话')" width="150" sortable="custom" />
      <el-table-column prop="telegram" :label="$t('Telegram')" width="140" sortable="custom" />
      <el-table-column prop="whatsapp" :label="$t('WhatsApp')" width="140" sortable="custom" />
      <el-table-column prop="wechat" :label="$t('WeChat')" width="140" sortable="custom" />
      <el-table-column prop="intent" :label="$t('意向描述')" min-width="220" show-overflow-tooltip />
      <el-table-column :label="$t('资料完整度')" width="150">
        <template #default="{ row }">
          <el-tooltip
            v-if="leadMissingInfo(row).length"
            :content="`${$t('待完善')}：${leadMissingInfo(row).map((item) => $t(item)).join('、')}`"
          >
            <el-progress :percentage="row.completeness || 0" :stroke-width="12" :show-text="false" style="width:80px" />
          </el-tooltip>
          <el-tooltip
            v-else-if="leadInfoReady(row) && row.status !== 'qualified'"
            :content="$t('资料已齐全：点击「转为商机」将先把线索置为已合格，再填写转化问卷')"
          >
            <el-progress :percentage="row.completeness || 100" :stroke-width="12" :show-text="false" status="warning" style="width:80px" />
          </el-tooltip>
          <el-progress v-else :percentage="100" :stroke-width="12" :show-text="false" style="width:80px" />
          <span class="muted" style="margin-left:6px">{{ row.completeness || 0 }}%</span>
        </template>
      </el-table-column>
      <el-table-column :label="$t('可转商机')" width="100" align="center">
        <template #default="{ row }">
          <el-tag v-if="row.convertible" size="small" type="success">{{ $t('可转') }}</el-tag>
          <el-tag v-else-if="leadInfoReady(row)" size="small" type="warning">{{ $t('待合格') }}</el-tag>
          <el-tag v-else size="small" type="info">{{ $t('待完善') }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="status" :label="$t('状态')" width="110" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="statusType(row.status)">{{ statusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="$t('认领状态')" width="160">
        <template #default="{ row }">
          <el-tag size="small" :type="claimStageType(row)">{{ claimStageLabel(row) }}</el-tag>
          <el-tooltip v-if="row.pending_claim_request_id" :content="t('申请人：{name}', { name: row.pending_claim_by_name || '-' })">
            <el-tag size="small" type="warning" style="margin-left:4px">{{ $t('待店长审批') }}</el-tag>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column :label="$t('来源')" width="110">
        <template #default="{ row }">{{ sourceLabel(row.source) }}</template>
      </el-table-column>
      <el-table-column :label="$t('介绍人')" width="175">
        <template #default="{ row }">
          <div v-if="row.referrer_name" class="referrer-cell">
            <span class="referrer-cell__name">{{ row.referrer_name }}</span>
            <span class="referrer-cell__meta">
              {{ [row.referrer_relationship, row.referrer_contact].filter(Boolean).join(' · ') || '-' }}
            </span>
          </div>
          <span v-else class="muted">-</span>
        </template>
      </el-table-column>
      <el-table-column :label="$t('线索负责人')" width="150" sortable="custom" prop="owner_user_name">
        <template #default="{ row }">
          <el-tag v-if="!row.owner_user_id" size="small" type="danger">{{ $t('待认领') }}</el-tag>
          <span v-else>{{ row.owner_user_name || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="claimed_by_name" :label="$t('认领人')" width="110">
        <template #default="{ row }">{{ row.claimed_by_name || '-' }}</template>
      </el-table-column>
      <el-table-column prop="store_name" :label="$t('门店')" min-width="120" />
      <el-table-column prop="customer_code" :label="$t('关联客户')" width="120">
        <template #default="{ row }">{{ row.customer_code || '-' }}</template>
      </el-table-column>
      <el-table-column prop="created_by_name" :label="$t('创建人')" width="110" />
      <el-table-column prop="created_at" :label="$t('创建时间')" min-width="160" sortable="custom" />
      <el-table-column :label="$t('操作')" width="430" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openDetail(row)">{{ $t('详情') }}</el-button>
          <el-button
            v-if="canTransfer && row.owner_user_id"
            size="small" text type="warning" @click="openTransfer(row)"
          >{{ $t('移交') }}</el-button>
          <el-button
            v-if="canWriteRow(row)"
            size="small" text type="info" :loading="syncingId === row.id" @click="syncCustomer(row)"
          >{{ $t('同步') }}</el-button>
          <el-button
            v-if="!row.owner_user_id && !row.pending_claim_request_id
              && !['qualified', 'lost_lead', 'disqualified'].includes(row.status)
              && ((auth.role === 'store_manager' && claimStageOf(row) === 'manager')
                || (auth.role === 'store_clerk' && claimStageOf(row) === 'clerk'))"
            size="small" text type="warning" @click="claim(row)"
          >{{ $t('认领') }}</el-button>
          <el-button
            v-if="canWriteRow(row)"
            size="small" text type="primary" @click="openEdit(row)"
          >{{ !row.owner_user_id ? $t('分配') : $t('编辑') }}</el-button>
          <el-button
            v-if="leadInfoReady(row) && canWriteRow(row) && !row.prospect_id && !row.pending_conversion_id"
            size="small" text type="success" :loading="qualifyingId === row.id" @click="qualifyLead(row)"
          >{{ $t('转为商机') }}</el-button>
          <el-tag
            v-if="row.pending_conversion_id && !row.prospect_id"
            size="small" type="warning" class="conversion-pending-tag"
          >{{ $t('转化审批中') }}</el-tag>
          <el-button
            v-if="canWriteRow(row)"
            size="small" text type="danger" @click="removeLead(row)"
          >{{ $t('删除') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t(editingId ? '编辑线索' : '新增线索')" width="680px">
      <el-form label-position="top">
        <el-form-item v-if="!editingId" :label="$t('信息填写方式')" required>
          <el-radio-group v-model="contactInfoType" @change="onContactTypeChange">
            <el-radio-button value="customer">{{ $t('客户信息') }}</el-radio-button>
            <el-radio-button value="referrer">{{ $t('中间人信息') }}</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-alert
          v-if="editingId || contactInfoType === 'referrer'"
          type="warning"
          show-icon
          :closable="false"
          class="referrer-privacy-alert"
          :title="$t('中间人/介绍人属于敏感第三方信息；必须严格保护其信息安全与合法利益，不得泄露、出售、违规共享或不当使用相关资料。')"
        />
        <el-form-item v-if="auth.isAdmin" :label="$t('门店')" required>
          <el-select v-model="form.store_id" style="width:100%" @change="onStoreChange">
            <el-option v-for="store in stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
        </el-form-item>
        <template v-if="editingId || contactInfoType === 'customer'">
        <el-form-item :label="$t('客户名称')" :required="!editingId && contactInfoType === 'customer'">
          <el-autocomplete
            v-model="form.contact_name"
            :fetch-suggestions="searchCustomers"
            :debounce="300"
            :trigger-on-focus="false"
            value-key="value"
            style="width:100%"
            :placeholder="$t('输入客户名称，实时匹配客户档案')"
            @select="onCustomerSelect"
            @input="onCustomerInput"
          >
            <template #default="{ item }">
              <div class="customer-option">
                <span>{{ item.value }}</span>
                <span class="customer-option-meta">
                  {{ item.code }}<template v-if="item.phone"> · {{ item.phone }}</template>
                </span>
              </div>
            </template>
          </el-autocomplete>
          <div v-if="matchedCustomer" class="customer-tip customer-tip-matched">
            {{ $t('已匹配客户') }}：{{ matchedCustomer.code }} {{ matchedCustomer.value }}
            <template v-if="matchedCustomer.phone"> · {{ matchedCustomer.phone }}</template>
            <template v-if="matchedCustomer.email"> · {{ matchedCustomer.email }}</template>
            <template v-if="matchedCustomer.address"> · {{ matchedCustomer.address }}</template>
          </div>
          <div v-else-if="customerNoMatch" class="customer-tip">
            <span class="muted">{{ $t('未匹配到已有客户') }}</span>
          </div>
          <div v-if="!editingId && !auth.isAdmin" class="customer-tip">
            <el-checkbox v-model="form.sync_customer_profile">
              {{ $t('将线索客户数据同步到客户档案') }}
            </el-checkbox>
            <span class="muted">{{ $t('未匹配到已有客户时将创建客户档案；已匹配时将更新新增或变更的客户信息') }}</span>
          </div>
        </el-form-item>
        <div v-if="!editingId && contactInfoType === 'customer'" class="customer-contact-hint">
          {{ $t('请至少填写电话、Telegram、WhatsApp、WeChat 中的一项') }}
        </div>
        <el-form-item :label="$t('电话')">
          <PhoneInput v-model="form.phone" :placeholder="$t('请输入手机号')" />
          <el-alert
            v-if="duplicateLeads.length || duplicateCustomers.length"
            type="warning"
            :closable="false"
            show-icon
            class="duplicate-lead-alert"
            :title="$t('检测到疑似重复线索或已有客户档案，请核对后再保存')"
          >
            <div v-if="duplicateCustomers.length" class="duplicate-group-title">
              {{ $t('已有客户档案（全局匹配）') }}
            </div>
            <div v-for="item in duplicateCustomers" :key="`c-${item.id}`" class="duplicate-lead-item">
              {{ item.code || `C${item.id}` }} · {{ item.name }} · {{ item.phone || '-' }} ·
              {{ item.store_name || '-' }} · {{ item.owner_user_name || $t('未分配') }}
            </div>
            <div v-if="duplicateLeads.length" class="duplicate-group-title">
              {{ $t('疑似重复线索') }}
            </div>
            <div v-for="item in duplicateLeads" :key="item.id" class="duplicate-lead-item">
              {{ item.lead_no }} · {{ item.contact_name }} · {{ item.phone || '-' }} ·
              {{ statusLabel(item.status) }} · {{ item.owner_user_name || $t('未分配') }}
            </div>
          </el-alert>
        </el-form-item>
        <el-form-item :label="$t('Telegram')">
          <el-input v-model="form.telegram" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('WhatsApp')">
          <el-input v-model="form.whatsapp" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('WeChat')">
          <el-input v-model="form.wechat" maxlength="120" />
        </el-form-item>
        </template>
        <div v-if="editingId || contactInfoType === 'referrer'" class="referrer-fields">
          <div class="referrer-fields__title">
            {{ editingId ? $t('中间人/介绍人信息') : $t('中间人/介绍人信息（必填）') }}
          </div>
          <div class="referrer-fields__grid">
            <el-form-item :label="$t('中间人姓名')" :required="!editingId && contactInfoType === 'referrer'">
              <el-input v-model="form.referrer_name" maxlength="120" :placeholder="$t('请输入中间人姓名')" />
            </el-form-item>
            <el-form-item :label="$t('中间人联系方式')" :required="!editingId && contactInfoType === 'referrer'">
              <el-input v-model="form.referrer_contact" maxlength="120" :placeholder="$t('请输入手机号或其他联系方式')" />
            </el-form-item>
            <el-form-item :label="$t('与客户关系')" :required="!editingId && contactInfoType === 'referrer'">
              <el-select
                v-model="form.referrer_relationship"
                filterable
                allow-create
                default-first-option
                clearable
                style="width:100%"
                :placeholder="$t('请选择或填写与客户关系')"
              >
                <el-option
                  v-for="item in REFERRER_RELATIONSHIP_OPTIONS"
                  :key="item"
                  :label="$t(item)"
                  :value="item"
                />
              </el-select>
            </el-form-item>
          </div>
        </div>
        <el-form-item :label="$t('意向描述')">
          <el-input v-model="form.intent" type="textarea" :rows="3" maxlength="1000" show-word-limit />
        </el-form-item>
        <el-form-item :label="$t('来源')">
          <el-select v-model="form.source" style="width:100%">
            <el-option v-for="item in SOURCE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('状态')">
          <el-select v-model="form.status" style="width:100%" :placeholder="$t('请选择状态')">
            <el-option
              v-for="item in STATUS_OPTIONS"
              :key="item.value"
              :value="item.value"
              :label="$t(item.label)"
            />
          </el-select>
        </el-form-item>
        <el-form-item
          v-if="auth.role !== 'store_clerk' && (!editingId || ownerAssignable)"
          :label="$t('线索负责人')"
        >
          <el-select
            v-model="form.owner_user_id"
            filterable clearable style="width:100%"
            :placeholder="$t('请选择负责人')"
            @change="onOwnerAssignChange"
          >
            <el-option
              v-for="owner in ownersForStore(form.store_id)"
              :key="owner.id"
              :value="owner.id"
              :label="owner.store_name ? `${owner.name}（${owner.store_name}）` : owner.name"
            />
          </el-select>
          <div v-if="!editingId" class="muted form-field-hint">
            {{ $t('不选择负责人时，线索将进入门店认领池，状态为未分配') }}
          </div>
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="form.remark" type="textarea" :rows="2" maxlength="500" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">
          {{ $t('保存') }}
        </el-button>
      </template>
    </el-dialog>

    <!-- 线索详情 + 跟进记录 -->
    <el-drawer v-model="drawer" :title="$t('线索详情')" size="640px">
      <div v-loading="detailLoading">
        <template v-if="detail">
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item :label="$t('线索号')">{{ detail.lead.lead_no }}</el-descriptions-item>
            <el-descriptions-item :label="$t('联系人')">{{ detail.lead.contact_name }}</el-descriptions-item>
            <el-descriptions-item :label="$t('电话')">{{ detail.lead.phone || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('Telegram')">{{ detail.lead.telegram || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('WhatsApp')">{{ detail.lead.whatsapp || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('WeChat')">{{ detail.lead.wechat || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('中间人姓名')">{{ detail.lead.referrer_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('中间人联系方式')">{{ detail.lead.referrer_contact || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('与客户关系')">{{ detail.lead.referrer_relationship || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('意向描述')">{{ detail.lead.intent || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('资料完整度')">
              {{ detail.lead.completeness ?? '-' }}%
              <span v-if="leadMissingInfo(detail.lead).length" class="muted">
                （{{ $t('待完善') }}：{{ leadMissingInfo(detail.lead).map((item) => $t(item)).join('、') }}）
              </span>
              <span
                v-else-if="leadInfoReady(detail.lead) && detail.lead.status !== 'qualified'"
                class="muted"
                style="color:var(--el-color-warning)"
              >
                （{{ $t('资料已齐全，可直接转为商机') }}）
              </span>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('状态')">
              <el-tag size="small" :type="statusType(detail.lead.status)">{{ statusLabel(detail.lead.status) }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('认领状态')">
              <el-tag size="small" :type="claimStageType(detail.lead)">{{ claimStageLabel(detail.lead) }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('来源')">{{ sourceLabel(detail.lead.source) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('线索负责人')">{{ detail.lead.owner_user_name || $t('待认领') }}</el-descriptions-item>
            <el-descriptions-item :label="$t('认领人')">{{ detail.lead.claimed_by_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('认领时间')">{{ detail.lead.claimed_at || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('门店')">{{ detail.lead.store_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('关联客户')">
              {{ detail.customer ? `${detail.customer.code} ${detail.customer.name}` : '-' }}
            </el-descriptions-item>
            <el-descriptions-item :label="$t('创建人')">{{ detail.lead.created_by_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('备注')">{{ detail.lead.remark || '-' }}</el-descriptions-item>
          </el-descriptions>

          <div class="detail-title">{{ $t('添加跟进') }}</div>
          <el-form label-position="top" v-if="canWriteRow(detail.lead)">
            <el-form-item :label="$t('跟进内容')">
              <el-input v-model="followup.content" type="textarea" :rows="2" maxlength="1000" show-word-limit />
            </el-form-item>
            <div class="followup-row">
              <el-select v-model="followup.status" clearable :placeholder="$t('更新状态')" style="width:150px">
                <el-option v-for="item in FOLLOWUP_STATUS_OPTIONS" :key="item.value"
                  :value="item.value" :label="$t(item.label)" />
              </el-select>
              <el-date-picker v-model="followup.next_follow_at" type="date" value-format="YYYY-MM-DD"
                :placeholder="$t('下一次跟进')" style="width:170px" />
              <el-button type="primary" :loading="followupSaving" @click="addFollowup">{{ $t('提交') }}</el-button>
            </div>
          </el-form>
          <div v-else class="muted">{{ $t('仅负责人可添加跟进') }}</div>

          <div class="detail-title">
            {{ $t('跟进记录') }}<span class="muted">（{{ detail.followups.length }}）</span>
          </div>
          <el-table :data="detail.followups" size="small" border max-height="36vh">
            <el-table-column prop="created_at" :label="$t('时间')" width="160" />
            <el-table-column prop="content" :label="$t('跟进内容')" min-width="220" show-overflow-tooltip />
            <el-table-column :label="$t('状态')" width="100">
              <template #default="{ row }">{{ row.status ? statusLabel(row.status) : '-' }}</template>
            </el-table-column>
            <el-table-column prop="next_follow_at" :label="$t('下一次跟进')" width="130">
              <template #default="{ row }">{{ row.next_follow_at || '-' }}</template>
            </el-table-column>
            <el-table-column prop="created_by_name" :label="$t('跟进人')" width="110" />
          </el-table>
          <div v-if="!detail.followups.length" class="muted" style="margin-top:10px">{{ $t('暂无跟进记录') }}</div>

          <div v-if="leadInfoReady(detail.lead)
            && !detail.prospect && !pendingConversionRequest && canWriteRow(detail.lead)" class="drawer-footer">
            <el-button
              type="success"
              :loading="qualifyingId === detail.lead.id"
              @click="qualifyLead(detail.lead)"
            >{{ $t('转为商机') }}</el-button>
          </div>
          <div v-else-if="pendingConversionRequest" class="drawer-footer">
            <el-tag type="warning" class="conversion-pending-banner">{{ $t('转化申请已提交，等待店长/管理员审批') }}</el-tag>
          </div>
          <div v-if="canTransfer && detail.lead.owner_user_id" class="drawer-footer">
            <el-button type="warning" @click="openTransfer(detail.lead)">{{ $t('移交线索') }}</el-button>
          </div>
        </template>
      </div>
    </el-drawer>

    <!-- 重复机会仲裁：同一客户已有在途商机时，由店长判定是否同一业务机会 -->
    <el-dialog v-model="arbitrationDialog" :title="$t('重复机会仲裁')" width="920px" class="arb-dialog">
      <div class="filters arb-filters" style="margin-bottom:12px">
        <el-select v-model="arbitrationStatus" style="width:160px" @change="loadArbitrations">
          <el-option value="pending" :label="$t('待仲裁')" />
          <el-option value="closed_duplicate" :label="$t('已判定重复')" />
          <el-option value="independent" :label="$t('已判定独立')" />
          <el-option value="all" :label="$t('全部')" />
        </el-select>
      </div>
      <ScrollTable ref="arbitrationTableRef" :loader="fetchArbitrations" height="420px" size="small">
        <el-table-column prop="lead_no" :label="$t('线索号')" width="140" />
        <el-table-column prop="customer_name" :label="$t('客户')" min-width="120" />
        <el-table-column prop="prospect_no" :label="$t('在途商机')" width="130" />
        <el-table-column prop="original_owner_user_name" :label="$t('原商机归属')" width="120" />
        <el-table-column prop="new_owner_user_name" :label="$t('新线索归属')" width="120" />
        <el-table-column prop="status" :label="$t('状态')" width="110">
          <template #default="{ row }">{{ arbitrationStatusLabel(row.status) }}</template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="190" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <template v-if="row.status === 'pending'">
              <el-button size="small" text type="danger" @click="reviewArbitration(row, 'duplicate')">
                {{ $t('判定重复') }}
              </el-button>
              <el-button size="small" text type="success" @click="reviewArbitration(row, 'independent')">
                {{ $t('判定独立') }}
              </el-button>
            </template>
            <span v-else class="muted">{{ row.reviewed_by_name || '-' }}</span>
          </template>
        </el-table-column>
      </ScrollTable>
    </el-dialog>

    <!-- 转为商机：填写问卷确定商机等级 -->
    <el-dialog v-model="prospectDialog" :title="$t('转为商机（填写问卷）')" width="720px">
      <p class="muted" style="margin-top:0">
        {{ $t('转商机时必须完成问卷，问卷总分决定商机等级；后续可在商机页更新问卷。') }}
      </p>
      <el-form label-position="top">
        <el-form-item :label="$t('预计金额')">
          <el-input-number v-model="prospectForm.expected_amount" :min="0" :precision="2" style="width:100%" />
        </el-form-item>
        <div class="quiz-list">
          <div v-for="(item, index) in QUIZ_ITEMS" :key="item.key" class="quiz-item">
            <div class="quiz-question">{{ index + 1 }}. {{ $t(item.label) }}</div>
            <el-radio-group
              v-model="prospectForm[item.key]"
              style="display:flex; flex-direction:column; align-items:flex-start; gap:2px"
            >
              <el-radio v-for="option in item.options" :key="option.value" :value="option.value">
                {{ $t(option.label) }}
              </el-radio>
            </el-radio-group>
          </div>
          <div class="quiz-total">
            {{ $t('问卷总分') }}：<strong>{{ prospectQuizAnswered ? prospectQuizTotal : '-' }}</strong> / 100
            <span class="muted">（{{ $t('完成 5 题后由服务端匹配商机等级') }}）</span>
          </div>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="prospectDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="success" :loading="prospectSaving" @click="submitQualify">{{ $t('确认转商机') }}</el-button>
      </template>
    </el-dialog>

    <!-- 线索移交：同店归属人；店长把销售名下线索移交给本人时转 admin 审批 -->
    <el-dialog v-model="transferDialog" :title="$t('移交线索')" width="min(520px, 92vw)">
      <el-form label-position="top">
        <el-form-item :label="$t('当前归属人')">
          <el-input :model-value="transferTarget?.owner_user_name || $t('待认领')" disabled />
        </el-form-item>
        <el-form-item :label="$t('新归属人')" required>
          <el-select v-model="transferForm.to_user_id" filterable style="width:100%"
            :placeholder="$t('请选择同店新归属人')">
            <el-option v-for="owner in ownersForStore(transferTarget?.store_id)" :key="owner.id" :value="owner.id"
              :label="owner.store_name ? `${owner.name}（${owner.store_name}）` : owner.name" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('移交原因')">
          <el-input v-model="transferForm.reason" type="textarea" :rows="3" maxlength="500" show-word-limit
            :placeholder="$t('选填，最多 500 字')" />
        </el-form-item>
      </el-form>
      <template #footer>
        <div class="transfer-dialog-footer">
          <el-button @click="transferDialog = false">{{ $t('取消') }}</el-button>
          <el-button type="primary" :loading="transferSaving" @click="submitTransfer">{{ $t('确认移交') }}</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.page-actions { display: flex; gap: 8px; }
.detail-title { margin: 16px 0 8px; font-weight: 600; }
.quiz-list { display: flex; flex-direction: column; gap: 10px; width: 100%; }
.quiz-item { border: 1px solid var(--el-border-color-lighter); border-radius: 6px; padding: 8px 12px; }
.quiz-question { font-size: 13px; font-weight: 600; margin-bottom: 4px; }
/* 单选项必须占满题目卡片并允许长译文（英/高棉语）换行，防止 390px 弹窗右缘静默截断 */
.quiz-item :deep(.el-radio) {
  margin-right: 0;
  width: 100%;
  align-self: stretch;
  height: auto;
  min-height: 28px;
  align-items: flex-start;
  white-space: normal;
}
.quiz-item :deep(.el-radio__input) { margin-top: 3px; }
.quiz-item :deep(.el-radio__label) {
  white-space: normal;
  word-break: break-word;
  overflow-wrap: anywhere;
  line-height: 1.45;
}
.quiz-total { font-size: 13px; }
.quiz-total .muted { font-size: 12px; }
/* 抽屉底部「转化审批中」长标签：整行展示并允许换行，禁止省略号截断 */
.conversion-pending-banner {
  width: 100%;
  height: auto;
  min-height: 32px;
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
  line-height: 1.5;
  padding: 8px 12px;
  border-radius: 6px;
  text-align: left;
}
.conversion-pending-banner :deep(span) {
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-word;
}
/* 列表行内审批中标签（高棉语等长译文）同样允许换行 */
.conversion-pending-tag {
  white-space: normal;
  height: auto;
  line-height: 1.4;
  max-width: 100%;
}
.conversion-pending-tag :deep(span) { white-space: normal; overflow-wrap: anywhere; }
.followup-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.drawer-footer { margin-top: 16px; display: flex; justify-content: flex-end; }
.customer-option { display: flex; justify-content: space-between; gap: 12px; min-width: 0; }
.customer-option-meta { color: #909399; font-size: 12px; white-space: nowrap; }
.customer-tip { margin-top: 6px; font-size: 12px; line-height: 1.6; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.customer-tip-matched { color: #67c23a; }
.duplicate-lead-alert { margin-top: 6px; }
.duplicate-group-title { font-weight: 600; margin: 4px 0 2px; }
.duplicate-lead-item { font-size: 12px; line-height: 1.7; opacity: 0.9; }
.referrer-privacy-alert { margin-bottom: 14px; }
.referrer-privacy-alert :deep(.el-alert__title) { line-height: 1.6; font-weight: 600; }
.customer-contact-hint { margin: -4px 0 10px; color: var(--el-color-warning-dark-2); font-size: 12px; line-height: 1.5; }
.referrer-fields {
  margin: 4px 0 18px;
  padding: 12px 14px 2px;
  border: 1px solid var(--el-color-warning-light-5);
  border-radius: 8px;
  background: var(--el-color-warning-light-9);
}
.referrer-fields__title { margin-bottom: 10px; font-size: 14px; font-weight: 700; color: var(--el-color-warning-dark-2); }
.referrer-fields__grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 12px; }

/* 手机端自适应：页头按钮两列、筛选区两列、表格与跟进区按视口收缩 */
@media (max-width: 768px) {
  .page-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    width: 100%;
  }
  .page-actions .el-button {
    width: 100%;
    margin: 0 !important;
    min-height: 46px;
    height: auto;
    padding: 8px 10px;
    font-size: 14px;
    white-space: normal;
  }
  /* 页头按钮（含「重复机会仲裁」英文长文案）统一整行堆叠，避免按钮内 span 被全局 nowrap 强制不换行而溢出 */
  .page-actions .el-button { grid-column: 1 / -1; }
  .page-actions :deep(.el-button > span) {
    white-space: normal;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .filters {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  /* 仲裁弹窗筛选区只有一个下拉：占满整行，保证「Pending Arbitration」等长英文选中项完整显示 */
  .filters.arb-filters { grid-template-columns: minmax(0, 1fr); }
  .filters > .el-input { grid-column: 1 / -1; }
  .filters > .el-select,
  .filters > .el-input-number { width: 100% !important; }
  .filters > .el-checkbox { grid-column: 1 / -1; margin-right: 0; }
  .filters > .el-button {
    grid-column: 1 / -1;
    width: 100%;
    margin-left: 0;
    min-height: 44px;
  }
  .referrer-fields { padding: 10px 10px 0; }
  .referrer-fields__grid { grid-template-columns: minmax(0, 1fr); }
  .leads-table { height: calc(100vh - 420px) !important; min-height: 320px; }
  .followup-row > .el-select,
  .followup-row > .el-date-editor { width: 100% !important; }
  .followup-row > .el-button { width: 100%; }
  .customer-option-meta { max-width: 55%; overflow: hidden; text-overflow: ellipsis; }
  .quiz-total { line-height: 1.8; }
  .drawer-footer .el-button { width: 100%; min-height: 44px; }
  .transfer-dialog-footer { display: flex; gap: 8px; }
  .transfer-dialog-footer .el-button { flex: 1; margin-left: 0; min-height: 42px; }
}

/* 列表「介绍人」双行单元格：姓名 + 关系·联系方式（超长省略，完整内容见详情） */
.referrer-cell { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.referrer-cell__name { font-weight: 600; color: #303133; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.referrer-cell__meta {
  font-size: 12px; color: #909399; line-height: 1.4;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.form-field-hint { font-size: 12px; line-height: 1.5; margin-top: 4px; }
</style>
