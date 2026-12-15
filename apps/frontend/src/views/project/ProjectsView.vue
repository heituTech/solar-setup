<script setup>
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, del } from '@/api/client';
import { t } from '@/i18n';
import { useAuthStore } from '@/stores/auth';
import { money, STAGE_LABEL, STAGE_TYPE } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';

const auth = useAuthStore();
const router = useRouter();
const tableRef = ref(null);
const filters = reactive({ keyword: '', status: '', include_cancelled: false });

const STAGES = computed(() => Object.entries(STAGE_LABEL).map(([value, label]) => ({ value, label: t(label) })));

const SYSTEM_TYPES = [
  { value: 'roof', label: '屋顶' },
  { value: 'ground', label: '地面' },
  { value: 'hybrid', label: '光储' },
];

const opportunityDialog = ref(false);
const opportunitySaving = ref(false);
const customerOptions = ref([]);
const opportunityForm = reactive({
  customer_id: null, customer_address: '', capacity_kw: 0,
  system_type: 'roof', requirements: '', remark: '',
});

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: filters.keyword, status: filters.status });
  if (filters.include_cancelled) params.set('include_cancelled', '1');
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/projects?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }

// 作废（软删除）：店长可作废在售工单，店员仅能作废本人创建的工单
async function cancelProject(row) {
  try {
    await ElMessageBox.confirm(
      t('确认作废该项目工单？仅签约前且未发生收款时可作废。'),
      t('提示'),
      { confirmButtonText: t('确认'), cancelButtonText: t('取消'), type: 'warning' },
    );
    await post(`/project/projects/${row.id}/cancel`, {});
    ElMessage.success(t('已作废'));
    load();
  } catch (error) { if (error !== 'cancel') ElMessage.error(error.message); }
}

// 硬删除：仅系统管理员，且仅限已作废、无收款/合同/领料/施工数据的工单
async function deleteProject(row) {
  try {
    await ElMessageBox.confirm(
      t('确认删除该项目工单？仅已作废且无收款、合同、领料与施工记录的工单可删除，删除后不可恢复。'),
      t('提示'),
      { confirmButtonText: t('确认删除'), cancelButtonText: t('取消'), type: 'warning' },
    );
    await del(`/project/projects/${row.id}`);
    ElMessage.success(t('已删除'));
    load();
  } catch (error) { if (error !== 'cancel') ElMessage.error(error.message); }
}

const canCancel = (row) => !['contracted', 'material_issued', 'constructing', 'constructed',
  'accepted', 'grid_connected', 'settled', 'closed', 'cancelled'].includes(row.status)
  && (auth.isManager || (auth.role === 'store_clerk' && Number(row.created_by) === Number(auth.user?.id)));

async function openOpportunity() {
  Object.assign(opportunityForm, {
    customer_id: null, customer_address: '', capacity_kw: 0,
    system_type: 'roof', requirements: '', remark: '',
  });
  opportunityDialog.value = true;
  try {
    const data = await get('/project/customers?page=1&page_size=200');
    customerOptions.value = data.items || [];
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  }
}

function onCustomerChange(customerId) {
  const customer = customerOptions.value.find((item) => item.id === customerId);
  opportunityForm.customer_address = customer?.address || '';
}

async function submitOpportunity() {
  if (!opportunityForm.customer_id) return ElMessage.warning(t('请选择客户'));
  if (!(Number(opportunityForm.capacity_kw) >= 0.1)) return ElMessage.warning(t('请填写装机容量'));
  opportunitySaving.value = true;
  try {
    const data = await post('/project/opportunities', { ...opportunityForm });
    ElMessage.success(t('商机已创建，项目编号 {projectNo}', { projectNo: data.project_no }));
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
      <el-table-column :label="$t('操作')" width="160" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click.stop="router.push(`/projects/${row.id}`)">{{ $t('详情') }}</el-button>
          <el-button v-if="canCancel(row)" size="small" text type="danger" @click.stop="cancelProject(row)">{{ $t('作废') }}</el-button>
          <el-button v-if="auth.isAdmin && row.status === 'cancelled'" size="small" text type="danger" @click.stop="deleteProject(row)">{{ $t('删除') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="opportunityDialog" :title="$t('新增商机')" width="560px">
      <el-form label-position="top">
        <el-form-item :label="$t('客户')" required>
          <el-select v-model="opportunityForm.customer_id" filterable style="width:100%" @change="onCustomerChange">
            <el-option v-for="customer in customerOptions" :key="customer.id" :value="customer.id"
              :label="`${customer.code} ${customer.name} ${customer.phone || ''}`" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('安装地址')">
          <el-input v-model="opportunityForm.customer_address" />
        </el-form-item>
        <el-form-item :label="$t('装机容量（kW）')">
          <el-input-number v-model="opportunityForm.capacity_kw" :min="0.1" :precision="3" style="width:100%" />
        </el-form-item>
        <el-form-item :label="$t('系统类型')">
          <el-select v-model="opportunityForm.system_type" style="width:100%">
            <el-option v-for="item in SYSTEM_TYPES" :key="item.value" :value="item.value" :label="$t(item.label)" />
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
  </div>
</template>
