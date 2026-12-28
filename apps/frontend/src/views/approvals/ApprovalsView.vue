<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('审批管理') }}</div>
    </div>

    <el-tabs v-model="activeTab" type="border-card" @tab-change="onTabChange">
      <el-tab-pane :label="$t('审批汇总')" name="list">
        <div class="filters">
          <el-select v-model="filters.status" style="width:150px" @change="load">
            <el-option v-for="item in STATUS_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
          </el-select>
          <el-select v-model="filters.biz_type" style="width:180px" @change="load">
            <el-option :value="'all'" :label="$t('全部业务类型')" />
            <el-option v-for="item in BIZ_TYPES" :key="item.value" :value="item.value" :label="$t(item.label)" />
          </el-select>
          <el-input
            v-model="filters.keyword" clearable style="width:230px"
            :placeholder="$t('单号 / 名称 / 申请人')" @keyup.enter="load"
          />
          <el-button @click="load">{{ $t('查询') }}</el-button>
        </div>

        <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 350px)">
          <el-table-column :label="$t('业务类型')" width="140">
            <template #default="{ row }">{{ bizLabel(row.biz_type) }}</template>
          </el-table-column>
          <el-table-column prop="biz_no" :label="$t('单号')" min-width="130" sortable="custom" />
          <el-table-column prop="title" :label="$t('业务名称')" min-width="150" show-overflow-tooltip />
          <el-table-column prop="summary" :label="$t('摘要')" min-width="170" show-overflow-tooltip />
          <el-table-column prop="requested_by_name" :label="$t('申请人')" width="110" sortable="custom" />
          <el-table-column prop="store_name" :label="$t('门店')" min-width="120" />
          <el-table-column :label="$t('审批状态')" width="110" sortable="custom" prop="status">
            <template #default="{ row }">
              <el-tag size="small" :type="statusType(row.status_group)">{{ statusLabel(row.status_group) }}</el-tag>
              <el-tag v-if="!row.flow_enabled" size="small" type="info" style="margin-left:4px">{{ $t('流程停用') }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="created_at" :label="$t('提交时间')" min-width="160" sortable="custom" />
          <el-table-column :label="$t('操作')" width="210" fixed="right" class-name="col-actions">
            <template #default="{ row }">
              <el-button size="small" text type="primary" @click="jump(row)">{{ $t('查看详情') }}</el-button>
              <el-button
                v-if="row.can_approve" size="small" text type="success"
                @click="approve(row)"
              >{{ $t('通过') }}</el-button>
              <el-button
                v-if="row.can_reject" size="small" text type="danger"
                @click="reject(row)"
              >{{ $t('驳回') }}</el-button>
            </template>
          </el-table-column>
        </ScrollTable>
      </el-tab-pane>

      <el-tab-pane v-if="auth.isAdmin" :label="$t('审批流配置')" name="flows">
        <div class="filters">
          <el-button type="primary" size="small" @click="openFlow()">+ {{ $t('新增审批流') }}</el-button>
        </div>
        <el-table :data="flows" size="small" border max-height="calc(100vh - 380px)">
          <el-table-column prop="flow_code" :label="$t('流程编码')" width="140" />
          <el-table-column prop="name" :label="$t('流程名称')" min-width="150" />
          <el-table-column :label="$t('业务类型')" width="150">
            <template #default="{ row }">{{ bizLabel(row.biz_type) }}</template>
          </el-table-column>
          <el-table-column :label="$t('审批角色')" width="110">
            <template #default="{ row }">{{ roleLabel(row.approver_role) }}</template>
          </el-table-column>
          <el-table-column :label="$t('启用状态')" width="100">
            <template #default="{ row }">
              <el-tag size="small" :type="row.enabled ? 'success' : 'info'">
                {{ $t(row.enabled ? '启用' : '停用') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="description" :label="$t('流程说明')" min-width="200" show-overflow-tooltip />
          <el-table-column :label="$t('操作')" width="150" fixed="right" class-name="col-actions">
            <template #default="{ row }">
              <el-button size="small" text type="primary" @click="openFlow(row)">{{ $t('编辑') }}</el-button>
              <el-button size="small" text :type="row.enabled ? 'warning' : 'success'" @click="toggleFlow(row)">
                {{ $t(row.enabled ? '停用' : '启用') }}
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="packageDetailVisible" :title="$t('套餐明细')" width="720px">
      <template v-if="packageDetail">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item :label="$t('套餐编码')">{{ packageDetail.code }}</el-descriptions-item>
          <el-descriptions-item :label="$t('套餐名称')">{{ packageDetail.name }}</el-descriptions-item>
          <el-descriptions-item :label="$t('套餐售价')">{{ money(packageDetail.sale_price) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('产品项数')">{{ packageDetail.component_count }}</el-descriptions-item>
          <el-descriptions-item :label="$t('创建人')">{{ packageDetail.created_by_name || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('创建时间')">{{ packageDetail.created_at }}</el-descriptions-item>
        </el-descriptions>
        <el-table :data="packageDetail.components || []" size="small" border style="margin-top:12px" max-height="320">
          <el-table-column prop="component_code" :label="$t('组件编码')" width="110" />
          <el-table-column prop="component_name" :label="$t('组件名称')" min-width="180" />
          <el-table-column prop="qty" :label="$t('数量')" width="90" align="right" />
          <el-table-column prop="component_unit" :label="$t('单位')" width="80" />
          <el-table-column :label="$t('组件售价')" width="110" align="right">
            <template #default="{ row }">{{ money(row.component_sale_price) }}</template>
          </el-table-column>
        </el-table>
      </template>
      <template #footer>
        <el-button type="primary" :loading="exportingPackagePdf" @click="exportPackagePdf">{{ $t('导出 PDF') }}</el-button>
        <el-button @click="packageDetailVisible = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>

    <!-- 个人指标/考核配置审批详情 -->
    <el-dialog
      v-model="staffDetailVisible"
      :title="$t('个人指标/考核配置审批')"
      width="min(780px, 94vw)"
      destroy-on-close
    >
      <TargetApprovalSummary
        :row="staffDetailRow || {}"
        :detail="staffDetail"
        :loading="staffDetailLoading"
      />
      <template #footer>
        <el-button @click="staffDetailVisible = false">{{ $t('关闭') }}</el-button>
        <el-button
          v-if="staffDetailRow?.can_reject" type="danger"
          @click="reject(staffDetailRow)"
        >{{ $t('驳回') }}</el-button>
        <el-button
          v-if="staffDetailRow?.can_approve" type="success"
          @click="approve(staffDetailRow)"
        >{{ $t('审批通过') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="flowDialog" :title="$t(flowForm.id ? '编辑审批流' : '新增审批流')" width="520px">
      <el-form label-position="top">
        <el-form-item :label="$t('流程编码')" required>
          <el-input v-model="flowForm.flow_code" maxlength="40" />
        </el-form-item>
        <el-form-item :label="$t('流程名称')" required>
          <el-input v-model="flowForm.name" maxlength="80" />
        </el-form-item>
        <el-form-item :label="$t('业务类型')" required>
          <el-select v-model="flowForm.biz_type" style="width:100%" filterable allow-create default-first-option>
            <el-option v-for="item in BIZ_TYPES" :key="item.value" :value="item.value" :label="$t(item.label)" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('审批角色')">
          <el-select v-model="flowForm.approver_role" style="width:100%">
            <el-option value="store_manager" :label="$t('店长')" />
            <el-option value="admin" :label="$t('系统管理员')" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('启用状态')">
          <el-switch v-model="flowForm.enabled" :active-text="$t('启用')" :inactive-text="$t('停用')" />
        </el-form-item>
        <el-form-item :label="$t('流程说明')">
          <el-input v-model="flowForm.description" type="textarea" :rows="3" maxlength="255" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="flowDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="saveFlow">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch } from '@/api/client';
import { money } from '@/utils/format';
import { downloadPackagePdf } from '@/utils/packagePdf';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';
import TargetApprovalSummary from './TargetApprovalSummary.vue';

const auth = useAuthStore();
const router = useRouter();
const activeTab = ref('list');
const tableRef = ref(null);
const saving = ref(false);
const flows = ref([]);
const flowDialog = ref(false);
const flowForm = ref({});

const filters = reactive({ status: 'pending', biz_type: 'all', keyword: '' });

const STATUS_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待审批' },
  { value: 'approved', label: '已通过' },
  { value: 'rejected', label: '已驳回' },
];
const BIZ_TYPES = [
  { value: 'customer_delete', label: '客户删除' },
  { value: 'customer_owner', label: '客户所属销售变更' },
  { value: 'quote', label: '报价审批' },
  { value: 'material_issue', label: '领料审批' },
  { value: 'lead_claim', label: '线索认领审批' },
  { value: 'prospect_loss', label: '商机流失审批' },
  { value: 'prospect_conversion', label: '线索转化商机审批' },
  { value: 'structural_quote', label: '结构工程报价审批' },
  { value: 'package_publish', label: '套餐上架审批' },
  { value: 'ownership_transfer', label: '线索/商机移交' },
  { value: 'project_create', label: '无商机项目工单' },
  { value: 'staff_target_change', label: '个人指标/考核配置审批' },
  { value: 'customer_refund', label: '客户退款审批' },
];

const bizLabel = (value) => t((BIZ_TYPES.find((item) => item.value === value) || {}).label || value || '-');
const roleLabel = (value) => t(value === 'admin' ? '系统管理员' : '店长');
const statusLabel = (value) => t(value === 'approved' ? '已通过' : value === 'rejected' ? '已驳回' : '待审批');
const statusType = (value) => (value === 'approved' ? 'success' : value === 'rejected' ? 'danger' : 'warning');

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size });
  if (filters.status && filters.status !== 'all') params.set('status', filters.status);
  if (filters.biz_type && filters.biz_type !== 'all') params.set('biz_type', filters.biz_type);
  if (filters.keyword) params.set('keyword', filters.keyword);
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/approvals?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }

function jump(row) {
  if (row.biz_type === 'package_publish') return openPackageDetail(row);
  if (row.biz_type === 'staff_target_change') return openStaffTargetDetail(row);
  if (!row.detail_path) return ElMessage.info(t('暂无可跳转的业务详情'));
  router.push(row.detail_path);
}

// 个人指标/考核配置审批：弹窗展示申请人、门店、月份、原因与前后值差异
const staffDetailVisible = ref(false);
const staffDetailRow = ref(null);
const staffDetail = ref(null);
const staffDetailLoading = ref(false);

async function openStaffTargetDetail(row) {
  staffDetailRow.value = row;
  staffDetail.value = null;
  staffDetailVisible.value = true;
  // 列表行已带结构化快照时直接使用，否则按申请列表回查
  if (row.before_json || row.proposed_json || row.before || row.proposed) {
    staffDetail.value = row;
    return;
  }
  staffDetailLoading.value = true;
  try {
    const params = new URLSearchParams();
    if (row.store_id) params.set('store_id', row.store_id);
    const month = row.month || row.target_month;
    if (month) params.set('month', month);
    let result = await get(`/project/staff-target-changes?${params.toString()}`);
    let items = result?.items || result?.list || (Array.isArray(result) ? result : []);
    let matched = items.find((item) => Number(item.id) === Number(row.biz_id));
    if (!matched && row.status_group) {
      // 首次未带状态过滤时，部分后端默认只返回待审批；按状态再查一次
      params.set('status', row.status_group);
      result = await get(`/project/staff-target-changes?${params.toString()}`);
      items = result?.items || result?.list || (Array.isArray(result) ? result : []);
      matched = items.find((item) => Number(item.id) === Number(row.biz_id));
    }
    staffDetail.value = matched || row;
  } catch (error) {
    // 回查失败不阻断审批：退化为展示审批行摘要
    staffDetail.value = row;
  } finally {
    staffDetailLoading.value = false;
  }
}

// staff_target_change 复用审批中心现有业务审批接口
async function decideStaffTarget(row, action, remark) {
  return post(
    `/approvals/staff_target_change/${row.biz_id}/${action}`,
    action === 'reject' ? { remark } : {},
  );
}

// 套餐上架审批：店长只读查看套餐明细后决定是否上架
const packageDetail = ref(null);
const packageDetailVisible = ref(false);
const exportingPackagePdf = ref(false);

async function openPackageDetail(row) {
  try {
    packageDetail.value = await get(`/pdm/products/${row.biz_id}`);
    packageDetailVisible.value = true;
  } catch (error) {
    ElMessage.error(error.message || t('加载套餐明细失败'));
  }
}

async function exportPackagePdf() {
  if (!packageDetail.value || exportingPackagePdf.value) return;
  exportingPackagePdf.value = true;
  try {
    await downloadPackagePdf(packageDetail.value);
  } catch (error) {
    ElMessage.error(error.message || t('导出失败'));
  } finally {
    exportingPackagePdf.value = false;
  }
}

async function approve(row) {
  try {
    await ElMessageBox.confirm(
      t('确认通过{type}「{name}」吗？', { type: bizLabel(row.biz_type), name: row.biz_no || row.title }),
      t('审批通过'),
      { confirmButtonText: t('通过'), cancelButtonText: t('取消'), type: 'warning' }
    );
  } catch { return; }
  try {
    if (row.biz_type === 'staff_target_change') {
      await decideStaffTarget(row, 'approve', '');
    } else {
      await post(`/approvals/${row.biz_type}/${row.biz_id}/approve`, {});
    }
    ElMessage.success(t('审批已通过'));
    staffDetailVisible.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

async function reject(row) {
  let remark = '';
  try {
    const result = await ElMessageBox.prompt(
      t('请输入驳回原因'),
      t('驳回{type}「{name}」', { type: bizLabel(row.biz_type), name: row.biz_no || row.title }),
      {
        confirmButtonText: t('驳回'),
        cancelButtonText: t('取消'),
        inputPlaceholder: t('请输入驳回原因'),
        inputValidator: (value) => (value && value.trim() ? true : t('请输入驳回原因')),
      }
    );
    remark = result.value.trim();
  } catch { return; }
  try {
    if (row.biz_type === 'staff_target_change') {
      await decideStaffTarget(row, 'reject', remark);
    } else {
      await post(`/approvals/${row.biz_type}/${row.biz_id}/reject`, { remark });
    }
    ElMessage.success(t('审批已驳回'));
    staffDetailVisible.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

async function loadFlows() {
  const result = await get('/approval-flows');
  flows.value = result.items || [];
}

function onTabChange(name) {
  if (name === 'flows' && auth.isAdmin) loadFlows();
}

function openFlow(row = null) {
  flowForm.value = row ? {
    id: row.id,
    flow_code: row.flow_code,
    name: row.name,
    biz_type: row.biz_type,
    approver_role: row.approver_role,
    enabled: Boolean(row.enabled),
    description: row.description || '',
  } : {
    id: null,
    flow_code: '',
    name: '',
    biz_type: 'quote',
    approver_role: 'store_manager',
    enabled: true,
    description: '',
  };
  flowDialog.value = true;
}

async function saveFlow() {
  if (!flowForm.value.flow_code || !flowForm.value.name || !flowForm.value.biz_type) {
    return ElMessage.warning(t('请填写流程编码、名称和业务类型'));
  }
  saving.value = true;
  try {
    const payload = { ...flowForm.value, enabled: flowForm.value.enabled ? 1 : 0 };
    if (flowForm.value.id) await patch(`/approval-flows/${flowForm.value.id}`, payload);
    else await post('/approval-flows', payload);
    ElMessage.success(t('已保存'));
    flowDialog.value = false;
    await loadFlows();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

async function toggleFlow(row) {
  try {
    await patch(`/approval-flows/${row.id}/toggle`, {});
    ElMessage.success(t('已更新'));
    await loadFlows();
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

onMounted(async () => {
  if (auth.isAdmin) await loadFlows();
});
</script>

<style scoped>
.filters { margin-bottom: 12px; }
</style>
