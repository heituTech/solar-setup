<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { del, get, post } from '@/api/client';
import { t } from '@/i18n';
import { useAuthStore } from '@/stores/auth';
import { money, quantity, ISSUE_STATUS } from '@/utils/format';
import { filterProductsByRole } from '@/utils/materialCategory';
import ScrollTable from '@/components/ScrollTable.vue';

const auth = useAuthStore();
const tab = ref('stocks');
const options = ref({ stores: [], products: [] });
const stocks = reactive({ keyword: '', store_id: null, low: '' });
const issues = reactive({ status: '', keyword: '' });
const movements = reactive({ type: '' });
const lowFilters = reactive({ keyword: '' });
const stocksTableRef = ref(null);
const issuesTableRef = ref(null);
const movementsTableRef = ref(null);
const lowTableRef = ref(null);
// 入库/盘点与领料只能选最小单元产品：服务、套餐、组合不可直接操作库存
const stockableProducts = computed(() => (options.value.products || []).filter((product) => product.product_type === 'material' && product.category !== 'service'));
// 新建领料单按当前角色过滤可选物料（销售仅主材）
const issueProducts = computed(() => filterProductsByRole(stockableProducts.value, auth.role));
const MOVEMENT_TYPE = { in: '入库', out: '出库', return: '退回', adjust: '盘点' };

// 新建领料单（门店店员/店长均可提交）
const issueDialog = ref(false);
const issueForm = reactive({ project_id: null, items: [], remark: '' });
const projects = ref([]);
const ISSUE_PROJECT_STATUS = ['contracted', 'material_issued', 'constructing'];

async function openIssue() {
  issueForm.project_id = null;
  issueForm.items = [{ product_id: null, qty: 1 }];
  issueForm.remark = '';
  try {
    const data = await get('/project/projects?page=1&page_size=200');
    projects.value = (data.items || []).filter((project) => ISSUE_PROJECT_STATUS.includes(project.status));
  } catch (error) {
    projects.value = [];
  }
  issueDialog.value = true;
}
function addIssueLine() { issueForm.items.push({ product_id: null, qty: 1 }); }
function removeIssueLine(index) { issueForm.items.splice(index, 1); }
async function submitIssue() {
  if (!issueForm.project_id) return ElMessage.warning(t('请选择项目工单'));
  const items = issueForm.items
    .filter((line) => line.product_id && Number(line.qty) > 0)
    .map((line) => ({ product_id: line.product_id, qty: Number(line.qty) }));
  if (!items.length) return ElMessage.warning(t('请选择领料产品'));
  try {
    await post('/inventory/issues', { project_id: issueForm.project_id, items, remark: issueForm.remark });
    ElMessage.success(t('领料申请已提交'));
    issueDialog.value = false;
    await loadIssues();
  } catch (error) { ElMessage.error(error.message); }
}

function stockQuery({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({
    page, page_size, keyword: stocks.keyword, store_id: stocks.store_id || '', low: stocks.low,
  });
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return query.toString();
}
function fetchStocks(payload) {
  return get(`/inventory/stocks?${stockQuery(payload)}`);
}
function fetchLowStocks({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size, low: '1', keyword: lowFilters.keyword });
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/inventory/stocks?${query.toString()}`);
}
function fetchIssues({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, status: issues.status, keyword: issues.keyword });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/inventory/issues?${params.toString()}`);
}
function fetchMovements({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, type: movements.type });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/inventory/movements?${params.toString()}`);
}

function loadStocks() { stocksTableRef.value?.reload(); }
function loadIssues() { issuesTableRef.value?.reload(); }
function loadMovements() { movementsTableRef.value?.reload(); }
function loadLow() { lowTableRef.value?.reload(); }

const adjustDialog = ref(false);
const adjustForm = reactive({ store_id: null, product_id: null, mode: 'in', qty: 1, cost_price: 0, safety_qty: 0, remark: '' });
function openAdjust(row) {
  adjustForm.store_id = row ? row.store_id : (options.value.stores[0]?.id || null);
  adjustForm.product_id = row ? row.product_id : null;
  adjustForm.mode = 'in';
  adjustForm.qty = 1;
  adjustForm.cost_price = row ? Number(row.cost_price) : 0;
  adjustForm.safety_qty = row ? Number(row.safety_qty) : 0;
  adjustForm.remark = '';
  adjustDialog.value = true;
}
// 选择产品后带出产品资料成本价，避免入库把库存成本记为 0
function onAdjustProductChange(productId) {
  if (!productId) return;
  const product = stockableProducts.value.find((item) => item.id === productId);
  if (product && Number(product.cost_price) > 0) adjustForm.cost_price = Number(product.cost_price);
}
// 盘点允许盘成 0；入库数量至少为 1
function onAdjustModeChange(mode) {
  if (mode !== 'set' && Number(adjustForm.qty) < 1) adjustForm.qty = 1;
}
async function submitAdjust() {
  try {
    await post('/inventory/stocks/adjust', adjustForm);
    ElMessage.success(t('库存已更新'));
    adjustDialog.value = false;
    await Promise.all([loadStocks(), loadLow(), loadMovements()]);
  } catch (error) { ElMessage.error(error.message); }
}
async function act(path, text) {
  try {
    await post(path);
    ElMessage.success(text);
    await Promise.all([loadIssues(), loadStocks()]);
  } catch (error) { ElMessage.error(error.message); }
}
function isCancel(error) { return error === 'cancel' || error === 'close'; }
async function removeStock(row) {
  try {
    await ElMessageBox.confirm(t('确认删除该库存记录？将同时删除该门店该产品的出入库流水，且不可恢复。'), t('提示'), { type: 'warning' });
    await del(`/inventory/stocks/${row.id}`);
    ElMessage.success(t('已删除'));
    await Promise.all([loadStocks(), loadLow(), loadMovements()]);
  } catch (error) {
    if (!isCancel(error)) ElMessage.error(error.message || String(error));
  }
}
async function removeMovement(row) {
  try {
    await ElMessageBox.confirm(t('确认删除该条出入库流水？删除后不可恢复。'), t('提示'), { type: 'warning' });
    await del(`/inventory/movements/${row.id}`);
    ElMessage.success(t('已删除'));
    await Promise.all([loadMovements(), loadStocks()]);
  } catch (error) {
    if (!isCancel(error)) ElMessage.error(error.message || String(error));
  }
}
async function removeIssue(row) {
  try {
    await ElMessageBox.confirm(t('确认删除该领料单？仅未出库且无退料记录的领料单可删除，删除后不可恢复。'), t('提示'), { type: 'warning' });
    await del(`/inventory/issues/${row.id}`);
    ElMessage.success(t('已删除'));
    await loadIssues();
  } catch (error) {
    if (!isCancel(error)) ElMessage.error(error.message || String(error));
  }
}

onMounted(async () => {
  options.value = await get('/master/options');
});
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('库存领料') }}</div>
      <el-button v-if="auth.canStock" type="primary" @click="openAdjust(null)">{{ $t('+ 入库 / 盘点') }}</el-button>
    </div>
    <el-tabs v-model="tab" type="border-card">
      <el-tab-pane :label="$t('门店库存')" name="stocks" lazy>
        <div class="filters">
          <el-input v-model="stocks.keyword" :placeholder="$t('产品编码 / 名称')" clearable style="width:220px" @keyup.enter="loadStocks" />
          <el-select v-model="stocks.store_id" :placeholder="$t('门店')" clearable style="width:160px" @change="loadStocks">
            <el-option v-for="store in options.stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
          <el-checkbox v-model="stocks.low" true-value="1" false-value="" @change="loadStocks">{{ $t('只看低库存') }}</el-checkbox>
        </div>
        <ScrollTable ref="stocksTableRef" :loader="fetchStocks" height="calc(100vh - 360px)">
          <el-table-column prop="product_code" :label="$t('编码')" min-width="110" sortable="custom" />
          <el-table-column prop="product_name" :label="$t('产品')" min-width="180" sortable="custom" />
          <el-table-column prop="store_name" :label="$t('门店')" min-width="130" sortable="custom" />
          <el-table-column prop="qty" :label="$t('库存')" min-width="100" sortable="custom"><template #default="{ row }">{{ quantity(row.qty) }}</template></el-table-column>
          <el-table-column prop="unit" :label="$t('单位')" width="80" sortable="custom" />
          <el-table-column prop="safety_qty" :label="$t('安全库存')" min-width="100" sortable="custom"><template #default="{ row }">{{ quantity(row.safety_qty) }}</template></el-table-column>
          <el-table-column prop="cost_price" :label="$t('单位成本')" min-width="110" align="right" sortable="custom"><template #default="{ row }">{{ money(row.cost_price) }}</template></el-table-column>
          <el-table-column :label="$t('状态')" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="Number(row.qty) <= Number(row.safety_qty) ? 'danger' : 'success'">
                {{ Number(row.qty) <= Number(row.safety_qty) ? $t('预警') : $t('正常') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('操作')" width="170" class-name="col-actions" fixed="right">
            <template #default="{ row }">
              <el-button v-if="auth.canStock" size="small" text type="primary" @click="openAdjust(row)">{{ $t('调整') }}</el-button>
              <el-button v-if="auth.isAdmin" size="small" text type="danger" @click="removeStock(row)">{{ $t('删除') }}</el-button>
            </template>
          </el-table-column>
        </ScrollTable>
      </el-tab-pane>

      <el-tab-pane :label="$t('领料单')" name="issues" lazy>
        <div class="page-header">
          <div class="muted">{{ $t('领料申请提交后由店长审批，审批通过并出库后扣减门店库存。') }}</div>
          <el-button v-if="auth.canStock" type="primary" @click="openIssue">+ {{ $t('新建领料单') }}</el-button>
        </div>
        <div class="filters">
          <el-input v-model="issues.keyword" :placeholder="$t('领料单号 / 项目编号')" clearable style="width:220px" @keyup.enter="loadIssues" />
          <el-select v-model="issues.status" :placeholder="$t('状态')" clearable style="width:130px" @change="loadIssues">
            <el-option v-for="(label, value) in ISSUE_STATUS" :key="value" :label="$t(label)" :value="value" />
          </el-select>
          <el-button @click="loadIssues">{{ $t('查询') }}</el-button>
        </div>
        <ScrollTable ref="issuesTableRef" :loader="fetchIssues" height="calc(100vh - 360px)">
          <el-table-column prop="issue_no" :label="$t('领料单号')" min-width="160" sortable="custom" />
          <el-table-column prop="project_no" :label="$t('项目编号')" min-width="150" sortable="custom" />
          <el-table-column prop="customer_name" :label="$t('客户')" min-width="120" sortable="custom" />
          <el-table-column prop="total_cost" :label="$t('成本')" min-width="110" align="right" sortable="custom"><template #default="{ row }">{{ money(row.total_cost) }}</template></el-table-column>
          <el-table-column prop="status" :label="$t('状态')" width="100" sortable="custom">
            <template #default="{ row }"><el-tag size="small" :type="row.status === 'issued' ? 'success' : row.status === 'approved' ? 'primary' : 'info'">{{ $t(ISSUE_STATUS[row.status]) }}</el-tag></template>
          </el-table-column>
          <el-table-column prop="requested_by_name" :label="$t('申请人')" min-width="100" sortable="custom" />
          <el-table-column prop="created_at" :label="$t('创建时间')" min-width="160" sortable="custom" />
          <el-table-column :label="$t('操作')" width="280" class-name="col-actions" fixed="right">
            <template #default="{ row }">
              <el-button v-if="auth.canStock && row.status === 'draft'" size="small" text type="primary" @click="act(`/inventory/issues/${row.id}/approve`, $t('已审批'))">{{ $t('审批') }}</el-button>
              <el-button v-if="auth.canStock && row.status === 'approved'" size="small" text type="success" @click="act(`/inventory/issues/${row.id}/out`, $t('已出库'))">{{ $t('出库') }}</el-button>
              <el-button v-if="auth.isAdmin && row.status !== 'issued'" size="small" text type="danger" @click="removeIssue(row)">{{ $t('删除') }}</el-button>
            </template>
          </el-table-column>
        </ScrollTable>
      </el-tab-pane>

      <el-tab-pane :label="$t('库存预警')" name="low" lazy>
        <div class="filters">
          <el-input v-model="lowFilters.keyword" :placeholder="$t('产品编码 / 名称')" clearable style="width:220px" @keyup.enter="loadLow" />
          <el-button @click="loadLow">{{ $t('查询') }}</el-button>
        </div>
        <ScrollTable ref="lowTableRef" :loader="fetchLowStocks" height="calc(100vh - 360px)">
          <el-table-column prop="product_code" :label="$t('编码')" min-width="110" sortable="custom" />
          <el-table-column prop="product_name" :label="$t('产品')" min-width="180" sortable="custom" />
          <el-table-column prop="store_name" :label="$t('门店')" min-width="140" sortable="custom" />
          <el-table-column prop="qty" :label="$t('当前库存')" min-width="110" sortable="custom"><template #default="{ row }">{{ quantity(row.qty) }}</template></el-table-column>
          <el-table-column prop="safety_qty" :label="$t('安全库存')" min-width="110" sortable="custom"><template #default="{ row }">{{ quantity(row.safety_qty) }}</template></el-table-column>
          <el-table-column prop="unit" :label="$t('单位')" width="80" />
        </ScrollTable>
      </el-tab-pane>

      <el-tab-pane v-if="auth.canStock" :label="$t('出入库流水')" name="movements" lazy>
        <div class="filters">
          <el-select v-model="movements.type" :placeholder="$t('类型')" clearable style="width:140px" @change="loadMovements">
            <el-option :label="$t('入库')" value="in" /><el-option :label="$t('出库')" value="out" />
            <el-option :label="$t('退回')" value="return" /><el-option :label="$t('盘点')" value="adjust" />
          </el-select>
          <el-button @click="loadMovements">{{ $t('查询') }}</el-button>
        </div>
        <ScrollTable ref="movementsTableRef" :loader="fetchMovements" height="calc(100vh - 360px)">
          <el-table-column prop="created_at" :label="$t('时间')" min-width="160" sortable="custom" />
          <el-table-column prop="product_name" :label="$t('产品')" min-width="160" sortable="custom" />
          <el-table-column prop="type" :label="$t('类型')" width="90" sortable="custom">
            <template #default="{ row }">{{ $t(MOVEMENT_TYPE[row.type] || row.type) }}</template>
          </el-table-column>
          <el-table-column prop="qty" :label="$t('数量')" min-width="100" sortable="custom"><template #default="{ row }">{{ quantity(row.qty) }}</template></el-table-column>
          <el-table-column prop="before_qty" :label="$t('变更前')" min-width="100" sortable="custom"><template #default="{ row }">{{ quantity(row.before_qty) }}</template></el-table-column>
          <el-table-column prop="after_qty" :label="$t('变更后')" min-width="100" sortable="custom"><template #default="{ row }">{{ quantity(row.after_qty) }}</template></el-table-column>
          <el-table-column prop="amount" :label="$t('金额')" min-width="110" align="right" sortable="custom"><template #default="{ row }">{{ money(row.amount) }}</template></el-table-column>
          <el-table-column prop="operator_name" :label="$t('操作人')" min-width="100" sortable="custom" />
          <el-table-column prop="remark" :label="$t('备注')" min-width="180" />
          <el-table-column v-if="auth.isAdmin" :label="$t('操作')" width="90" class-name="col-actions" fixed="right">
            <template #default="{ row }">
              <el-button size="small" text type="danger" @click="removeMovement(row)">{{ $t('删除') }}</el-button>
            </template>
          </el-table-column>
        </ScrollTable>
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="adjustDialog" :title="$t('入库 / 盘点')" width="500px">
      <el-form label-width="100px">
        <el-form-item :label="$t('门店')">
          <el-select v-model="adjustForm.store_id" style="width:100%">
            <el-option v-for="store in options.stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('产品')">
          <el-select v-model="adjustForm.product_id" filterable style="width:100%" @change="onAdjustProductChange">
            <el-option v-for="product in stockableProducts" :key="product.id" :value="product.id" :label="`${product.code} ${product.name}`" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('方式')">
          <el-radio-group v-model="adjustForm.mode" @change="onAdjustModeChange">
            <el-radio value="in">{{ $t('入库') }}</el-radio>
            <el-radio value="set">{{ $t('盘点（设为）') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="$t('数量')"><el-input-number v-model="adjustForm.qty" :min="adjustForm.mode === 'set' ? 0 : 1" :precision="0" :step="1" style="width:100%" /></el-form-item>
        <el-form-item :label="$t('单位成本')"><el-input-number v-model="adjustForm.cost_price" :min="0" :precision="2" style="width:100%" /></el-form-item>
        <el-form-item :label="$t('安全库存')"><el-input-number v-model="adjustForm.safety_qty" :min="0" :precision="0" :step="1" style="width:100%" /></el-form-item>
        <el-form-item :label="$t('备注')"><el-input v-model="adjustForm.remark" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="adjustDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitAdjust">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="issueDialog" :title="$t('新建领料单')" width="680px">
      <el-form label-position="top">
        <el-form-item :label="$t('项目工单')" required>
          <el-select v-model="issueForm.project_id" filterable style="width:100%" :placeholder="$t('选择项目工单')">
            <el-option v-for="project in projects" :key="project.id" :value="project.id"
              :label="`${project.project_no} ${project.customer_name}`" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('领料明细')">
          <div style="width:100%">
            <div v-for="(line, index) in issueForm.items" :key="index" class="line-row issue-line-row">
              <el-select class="issue-line-product" v-model="line.product_id" filterable :placeholder="$t('选择产品')">
                <el-option v-for="product in issueProducts" :key="product.id" :value="product.id"
                  :label="`${product.code} ${product.name}（${product.unit}）`" />
              </el-select>
              <el-input-number class="issue-line-qty" v-model="line.qty" :min="1" :precision="0" :step="1" />
              <el-button class="issue-line-delete" text type="danger" @click="removeIssueLine(index)">{{ $t('删除') }}</el-button>
            </div>
            <el-button text type="primary" @click="addIssueLine">+ {{ $t('添加一行') }}</el-button>
          </div>
        </el-form-item>
        <el-form-item :label="$t('备注')"><el-input v-model="issueForm.remark" type="textarea" :rows="2" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="issueDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="submitIssue">{{ $t('提交领料') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.issue-line-row { display: flex; gap: 8px; margin-bottom: 8px; align-items: center; }
.issue-line-product { flex: 1; min-width: 0; }
.issue-line-qty { width: 120px; flex: none; }
.issue-line-delete { flex: none; margin-left: 0; }

@media (max-width: 768px) {
  .issue-line-row { flex-wrap: wrap; }
  .issue-line-product { flex: 0 0 100%; order: 1; width: 100%; }
  .issue-line-qty { order: 2; width: 96px !important; }
  .issue-line-delete { order: 3; margin-left: auto; }
}
</style>
