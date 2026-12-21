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
const opportunityForm = reactive({
  prospect_id: null, customer_address: '', capacity_kw: 0,
  has_grid_connection: null, requirements: '', remark: '',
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
  Object.assign(opportunityForm, {
    prospect_id: null, customer_address: '', capacity_kw: 0,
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
    ElMessage.error(error.message);
  } finally {
    opportunitySaving.value = false;
  }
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
      <el-table-column prop="status" :label="$t('阶段')" width="130" sortable="custom">
        <template #default="{ row }"><el-tag size="small" :type="STAGE_TYPE[row.status]">{{ $t(STAGE_LABEL[row.status] || row.status) }}</el-tag></template>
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

    <el-dialog v-model="opportunityDialog" :title="$t('新的工程项目')" width="560px">
      <el-form label-position="top">
        <el-form-item :label="$t('商机')" required>
          <el-select v-model="opportunityForm.prospect_id" filterable style="width:100%" @change="onProspectChange">
            <el-option v-for="prospect in prospectOptions" :key="prospect.id" :value="prospect.id"
              :label="`${prospect.prospect_no} ${prospect.name} ${prospect.phone || ''}`" />
          </el-select>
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
      </el-form>
      <template #footer>
        <el-button @click="opportunityDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="opportunitySaving" @click="submitOpportunity">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <ProjectOperationDialog ref="operationDialog" @done="load" />
  </div>
</template>
