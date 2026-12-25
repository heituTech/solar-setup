<script setup>
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { get, post } from '@/api/client';
import { t } from '@/i18n';
import { useAuthStore } from '@/stores/auth';
import { money, STAGE_LABEL, STAGE_TYPE } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';
import ProjectOperationDialog from './ProjectOperationDialog.vue';

const auth = useAuthStore();
const router = useRouter();
const tableRef = ref(null);
const filters = reactive({ keyword: '', status: '', include_cancelled: false });

const STAGES = computed(() => Object.entries(STAGE_LABEL).map(([value, label]) => ({ value, label: t(label) })));

const GRID_CONNECTION_OPTIONS = [
  { value: 1, label: '是' },
  { value: 0, label: '否' },
];

const opportunityDialog = ref(false);
const opportunitySaving = ref(false);
const prospectOptions = ref([]);
// createMode=opportunity 绑定商机直接建工单；unbound 无商机提交店长审批申请
const createMode = ref('opportunity');
const opportunityForm = reactive({
  prospect_id: null, customer_address: '', capacity_kw: 0,
  has_grid_connection: null, requirements: '', remark: '',
});
const unboundForm = reactive({
  customer_name: '', customer_phone: '', customer_address: '', capacity_kw: 0,
  has_grid_connection: null, requirements: '', remark: '',
});

// 商机下拉按数据权限收敛：admin 不过滤；店长由列表接口按店过滤；店员仅本人名下商机
const selectableProspects = computed(() => {
  if (auth.role === 'store_clerk') {
    return prospectOptions.value.filter(
      (item) => Number(item.owner_user_id) === Number(auth.user?.id),
    );
  }
  return prospectOptions.value;
});

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: filters.keyword, status: filters.status });
  if (filters.include_cancelled) params.set('include_cancelled', '1');
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/projects?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }

const operationDialog = ref(null);

function openOperation(row, action) {
  operationDialog.value?.open(row, action);
}

const canCancel = (row) => row.status !== 'cancelled'
  && (auth.role === 'store_manager' || (auth.role === 'store_clerk'
    && Number(row.sales_user_id || row.created_by) === Number(auth.user?.id)));

async function openOpportunity() {
  createMode.value = 'opportunity';
  Object.assign(opportunityForm, {
    prospect_id: null, customer_address: '', capacity_kw: 0,
    has_grid_connection: null, requirements: '', remark: '',
  });
  Object.assign(unboundForm, {
    customer_name: '', customer_phone: '', customer_address: '', capacity_kw: 0,
    has_grid_connection: null, requirements: '', remark: '',
  });
  opportunityDialog.value = true;
  try {
    const data = await get('/project/prospects?page=1&page_size=200');
    prospectOptions.value = data.items || [];
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  }
}

function onProspectChange(prospectId) {
  const prospect = prospectOptions.value.find((item) => item.id === prospectId);
  opportunityForm.customer_address = prospect?.customer_address || '';
}

async function submitOpportunity() {
  if (!opportunityForm.prospect_id) return ElMessage.warning(t('请选择商机'));
  if (!(Number(opportunityForm.capacity_kw) >= 0.1)) return ElMessage.warning(t('请填写装机容量'));
  if (opportunityForm.has_grid_connection === null || opportunityForm.has_grid_connection === undefined || opportunityForm.has_grid_connection === '') {
    return ElMessage.warning(t('请选择是否有电网接通'));
  }
  opportunitySaving.value = true;
  try {
    const data = await post('/project/opportunities', { ...opportunityForm });
    ElMessage.success(t('项目已创建，项目编号 {projectNo}', { projectNo: data.project_no }));
    opportunityDialog.value = false;
    await load();
  } catch (error) {
    if (error.code === 'prospect_bind_forbidden') {
      ElMessage.error(t('仅商机归属人或本店店长可绑定该商机，可改用无商机申请'));
    } else {
      ElMessage.error(error.message);
    }
  } finally {
    opportunitySaving.value = false;
  }
}

// 无商机项目工单：提交店长审批，通过后才生成工单
async function submitUnbound() {
  if (!String(unboundForm.customer_name || '').trim()) return ElMessage.warning(t('请填写客户名称'));
  opportunitySaving.value = true;
  try {
    const result = await post('/project/project-create-requests', { ...unboundForm });
    ElMessage.success(t('申请 {no} 已提交，待店长审批通过后生成工单', { no: result.request_no }));
    opportunityDialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('提交失败'));
  } finally {
    opportunitySaving.value = false;
  }
}

function submitDialog() {
  return createMode.value === 'unbound' ? submitUnbound() : submitOpportunity();
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('项目工单') }}</div>
      <el-button type="primary" @click="openOpportunity">+ {{ $t('新的工程项目') }}</el-button>
    </div>
    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('项目编号 / 客户 / 电话')" clearable style="width:240px" @keyup.enter="load" />
      <el-select v-model="filters.status" :placeholder="$t('阶段')" clearable style="width:160px" @change="load">
        <el-option v-for="item in STAGES" :key="item.value" :label="item.label" :value="item.value" />
      </el-select>
      <el-checkbox v-model="filters.include_cancelled" @change="load">{{ $t('显示已作废') }}</el-checkbox>
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 300px)" @row-click="(row) => router.push(`/projects/${row.id}`)">
      <el-table-column prop="project_no" :label="$t('项目编号')" min-width="160" sortable="custom" />
      <el-table-column prop="prospect_no" :label="$t('商机号')" width="130" />
      <el-table-column prop="customer_name" :label="$t('客户')" min-width="120" sortable="custom" />
      <el-table-column prop="customer_address" :label="$t('安装地址')" min-width="180" show-overflow-tooltip />
      <el-table-column prop="status" :label="$t('阶段')" width="150" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="STAGE_TYPE[row.status]">{{ $t(STAGE_LABEL[row.status] || row.status) }}</el-tag>
          <el-tooltip v-if="row.settlement_anomaly" placement="top" :content="$t('异常结清：该项目已结清，但缺少竣工验收通过记录，请核对施工与验收状态')">
            <el-tag size="small" type="danger" style="margin-left:4px">{{ $t('异常结清') }}</el-tag>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column prop="surveyor_name" :label="$t('勘测工程师')" min-width="120" sortable="custom" />
      <el-table-column prop="captain_name" :label="$t('施工队长')" min-width="110" sortable="custom" />
      <el-table-column prop="contract_amount" :label="$t('合同金额')" min-width="120" align="right" sortable="custom">
        <template #default="{ row }">{{ money(row.contract_amount) }}</template>
      </el-table-column>
      <el-table-column prop="store_name" :label="$t('门店')" min-width="120" sortable="custom" />
      <el-table-column prop="created_at" :label="$t('创建时间')" min-width="160" sortable="custom" />
      <el-table-column :label="$t('操作')" width="190" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click.stop="router.push(`/projects/${row.id}`)">{{ $t('详情') }}</el-button>
          <el-button v-if="canCancel(row)" size="small" text type="danger" @click.stop="openOperation(row, 'cancel')">{{ $t('作废') }}</el-button>
          <el-button v-if="auth.isAdmin" size="small" text type="danger" @click.stop="openOperation(row, 'delete')">{{ $t('删除') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog
      v-model="opportunityDialog"
      :title="createMode === 'unbound' ? $t('无商机工单申请') : $t('新的工程项目')"
      width="min(560px, 94vw)"
    >
      <el-radio-group v-model="createMode" class="create-mode-switch">
        <el-radio value="opportunity">{{ $t('绑定商机创建') }}</el-radio>
        <el-radio value="unbound">{{ $t('无商机工单（店长审批）') }}</el-radio>
      </el-radio-group>
      <el-form label-position="top">
        <template v-if="createMode === 'opportunity'">
          <el-form-item :label="$t('商机')" required>
            <el-select v-model="opportunityForm.prospect_id" filterable style="width:100%" @change="onProspectChange">
              <el-option v-for="prospect in selectableProspects" :key="prospect.id" :value="prospect.id"
                :label="`${prospect.prospect_no} ${prospect.name} ${prospect.phone || ''}`" />
            </el-select>
            <div v-if="auth.role === 'store_clerk'" class="muted form-tip">
              {{ $t('仅可选择归属给自己的商机；如需绑定其他商机，请联系店长') }}
            </div>
          </el-form-item>
          <el-form-item :label="$t('安装地址')">
            <el-input v-model="opportunityForm.customer_address" />
          </el-form-item>
          <el-form-item :label="$t('装机容量（kW）')">
            <el-input-number v-model="opportunityForm.capacity_kw" :min="0.1" :precision="3" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('是否有电网接通')" required>
            <el-select v-model="opportunityForm.has_grid_connection" style="width:100%" :placeholder="$t('请选择是否有电网接通')">
              <el-option v-for="item in GRID_CONNECTION_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('客户需求')">
            <el-input v-model="opportunityForm.requirements" type="textarea" :rows="3" />
          </el-form-item>
          <el-form-item :label="$t('备注')">
            <el-input v-model="opportunityForm.remark" />
          </el-form-item>
        </template>
        <template v-else>
          <el-form-item :label="$t('客户名称')" required>
            <el-input v-model="unboundForm.customer_name" maxlength="120" :placeholder="$t('请填写客户姓名')" />
          </el-form-item>
          <el-row :gutter="12">
            <el-col :xs="24" :sm="12">
              <el-form-item :label="$t('联系电话')">
                <el-input v-model="unboundForm.customer_phone" maxlength="40" />
              </el-form-item>
            </el-col>
            <el-col :xs="24" :sm="12">
              <el-form-item :label="$t('装机容量（kW）')">
                <el-input-number v-model="unboundForm.capacity_kw" :min="0" :precision="3" style="width:100%" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-form-item :label="$t('安装地址')">
            <el-input v-model="unboundForm.customer_address" maxlength="255" />
          </el-form-item>
          <el-form-item :label="$t('是否有电网接通')">
            <el-select v-model="unboundForm.has_grid_connection" style="width:100%">
              <el-option :value="1" :label="$t('是')" />
              <el-option :value="0" :label="$t('否')" />
              <el-option :value="null" :label="$t('未填')" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('客户需求')">
            <el-input v-model="unboundForm.requirements" type="textarea" :rows="3" maxlength="1000" show-word-limit />
          </el-form-item>
          <el-form-item :label="$t('备注')">
            <el-input v-model="unboundForm.remark" type="textarea" :rows="2" maxlength="500" show-word-limit />
          </el-form-item>
          <el-alert type="info" :closable="false" show-icon
            :title="$t('提交后生成待审批的无商机项目工单申请，店长审批通过后才会创建正式工单。')" />
        </template>
      </el-form>
      <template #footer>
        <div class="dialog-footer-row">
          <el-button @click="opportunityDialog = false">{{ $t('取消') }}</el-button>
          <el-button type="primary" :loading="opportunitySaving" @click="submitDialog">
            {{ createMode === 'unbound' ? $t('提交申请') : $t('保存') }}
          </el-button>
        </div>
      </template>
    </el-dialog>

    <ProjectOperationDialog ref="operationDialog" @done="load" />
  </div>
</template>

<style scoped>
.create-mode-switch { display: flex; gap: 16px; width: 100%; margin-bottom: 12px; }
.create-mode-switch .el-radio { margin-right: 0; }
.form-tip { font-size: 12px; line-height: 1.6; margin-top: 4px; }

@media (max-width: 768px) {
  .create-mode-switch { flex-direction: column; align-items: flex-start; gap: 8px; }
  .dialog-footer-row { display: flex; gap: 8px; }
  .dialog-footer-row .el-button { flex: 1; margin-left: 0; min-height: 42px; }
}
</style>
