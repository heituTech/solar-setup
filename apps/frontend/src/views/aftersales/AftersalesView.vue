<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { money } from '@/utils/format';
import { t } from '@/i18n';

const auth = useAuthStore();
const tab = ref('requests');
const loading = ref(false);
const summary = ref({ requests: {}, orders: {}, claims_pending: 0 });
const engineers = ref([]);

const requests = reactive({ items: [], total: 0, keyword: '', status: '', page: 1, page_size: 10 });
const orders = reactive({ items: [], total: 0, keyword: '', status: '', page: 1, page_size: 10 });
const claims = reactive({ items: [], total: 0, keyword: '', status: '', page: 1, page_size: 10 });

const isManager = computed(() => auth.role === 'admin' || auth.role === 'store_manager');
const isField = computed(() => ['admin', 'electrical_engineer', 'structural_engineer', 'construction_captain'].includes(auth.role));

const REQUEST_STATUS = { pending: '待处理', assigned: '已派工', processing: '处理中', resolved: '已解决', closed: '已关闭', cancelled: '已取消' };
const ORDER_STATUS = { created: '已创建', dispatched: '已派工', on_site: '上门中', completed: '已完成', closed: '已关闭', cancelled: '已取消' };
const CLAIM_STATUS = { submitted: '已提交', reviewing: '审核中', approved: '已通过', rejected: '已驳回', settled: '已结算' };
const CATEGORY = { repair: '维修', maintenance: '保养', consult: '咨询', complaint: '投诉' };
const PRIORITY = { low: '低', normal: '普通', high: '高', urgent: '紧急' };
const ROLE_LABEL = { electrical_engineer: '电气工程师', structural_engineer: '结构工程师', construction_captain: '施工队长' };

const reqDialog = ref(false);
const reqForm = reactive({ customer_name: '', customer_phone: '', category: 'repair', priority: 'normal', title: '', description: '', project_id: null });
const assignDialog = ref(false);
const assignForm = reactive({ id: null, engineer_id: null, scheduled_at: '', description: '' });
const completeDialog = ref(false);
const completeForm = reactive({ id: null, order_no: '', solution: '', labor_cost: 0, material_cost: 0 });
const claimDialog = ref(false);
const claimForm = reactive({ project_id: null, issue_type: '', description: '', claim_amount: 0 });
const reviewDialog = ref(false);
const reviewForm = reactive({ id: null, claim_no: '', status: 'approved', approved_amount: 0, review_note: '' });

async function loadSummary() {
  try { summary.value = await get('/aftersales/summary'); } catch { /* ignore */ }
}
async function loadRequests() {
  const q = `keyword=${encodeURIComponent(requests.keyword)}&status=${requests.status}&page=${requests.page}&page_size=${requests.page_size}`;
  const data = await get(`/aftersales/requests?${q}`);
  requests.items = data.items; requests.total = data.total;
}
async function loadOrders() {
  const q = `keyword=${encodeURIComponent(orders.keyword)}&status=${orders.status}&page=${orders.page}&page_size=${orders.page_size}`;
  const data = await get(`/aftersales/orders?${q}`);
  orders.items = data.items; orders.total = data.total;
}
async function loadClaims() {
  const q = `keyword=${encodeURIComponent(claims.keyword)}&status=${claims.status}&page=${claims.page}&page_size=${claims.page_size}`;
  const data = await get(`/aftersales/claims?${q}`);
  claims.items = data.items; claims.total = data.total;
}
async function loadAll() {
  loading.value = true;
  try { await Promise.all([loadSummary(), loadRequests(), loadOrders(), loadClaims()]); }
  finally { loading.value = false; }
}

async function loadEngineers() {
  try { engineers.value = (await get('/aftersales/engineers')).items; } catch { /* ignore */ }
}

/* 服务请求 */
function openReq() {
  Object.assign(reqForm, { customer_name: '', customer_phone: '', category: 'repair', priority: 'normal', title: '', description: '', project_id: null });
  reqDialog.value = true;
}
async function submitReq() {
  if (!reqForm.customer_name) return ElMessage.warning(t('请填写客户姓名'));
  try {
    const data = await post('/aftersales/requests', reqForm);
    reqDialog.value = false;
    ElMessage.success(t('服务请求 {requestNo} 已创建', { requestNo: data.request_no }));
    loadAll();
  } catch (error) { ElMessage.error(error.message || t('创建失败')); }
}
function openAssign(row) {
  Object.assign(assignForm, { id: row.id, engineer_id: null, scheduled_at: '', description: row.description || '' });
  assignDialog.value = true;
}
async function submitAssign() {
  if (!assignForm.engineer_id) return ElMessage.warning(t('请选择工程师'));
  try {
    const data = await post(`/aftersales/requests/${assignForm.id}/assign`, assignForm);
    assignDialog.value = false;
    ElMessage.success(t('已派工：{orderNo}', { orderNo: data.order_no }));
    loadAll();
  } catch (error) { ElMessage.error(error.message || t('派工失败')); }
}

/* 服务工单 */
async function startOrder(row) {
  try { await post(`/aftersales/orders/${row.id}/start`); ElMessage.success(t('已开始上门')); loadAll(); }
  catch (error) { ElMessage.error(error.message); }
}
function openComplete(row) {
  Object.assign(completeForm, { id: row.id, order_no: row.order_no, solution: '', labor_cost: 0, material_cost: 0 });
  completeDialog.value = true;
}
async function submitComplete() {
  if (!completeForm.solution) return ElMessage.warning(t('请填写处理方案'));
  try {
    await post(`/aftersales/orders/${completeForm.id}/complete`, completeForm);
    completeDialog.value = false;
    ElMessage.success(t('工单已完成'));
    loadAll();
  } catch (error) { ElMessage.error(error.message || t('提交失败')); }
}

/* 质保索赔 */
function openClaim() {
  Object.assign(claimForm, { project_id: null, issue_type: '', description: '', claim_amount: 0 });
  claimDialog.value = true;
}
async function submitClaim() {
  if (!claimForm.project_id) return ElMessage.warning(t('请填写项目ID'));
  try {
    const data = await post('/aftersales/claims', claimForm);
    claimDialog.value = false;
    ElMessage.success(t('索赔单 {claimNo} 已提交', { claimNo: data.claim_no }));
    loadAll();
  } catch (error) { ElMessage.error(error.message || t('提交失败')); }
}
function openReview(row) {
  Object.assign(reviewForm, { id: row.id, claim_no: row.claim_no, status: 'approved', approved_amount: Number(row.claim_amount) || 0, review_note: '' });
  reviewDialog.value = true;
}
async function submitReview() {
  try {
    await post(`/aftersales/claims/${reviewForm.id}/review`, reviewForm);
    reviewDialog.value = false;
    ElMessage.success(t('审核完成'));
    loadAll();
  } catch (error) { ElMessage.error(error.message || t('审核失败')); }
}

/* 回访 */
async function quickFeedback(row) {
  try {
    const { value } = await ElMessageBox.prompt(t('输入满意度评分（1-5）'), t('回访：{orderNo}', { orderNo: row.order_no }), {
      inputValue: '5', inputPattern: /^[1-5]$/, inputErrorMessage: t('请输入 1-5'),
    });
    await post('/aftersales/feedback', { order_id: row.id, score: Number(value), channel: 'phone' });
    ElMessage.success(t('回访已记录'));
    loadSummary();
  } catch (error) { if (error !== 'cancel') ElMessage.error(error.message); }
}

onMounted(async () => { await loadEngineers(); await loadAll(); });
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('售后服务') }}</div>
      <div style="display:flex;gap:8px">
        <span class="stat">{{ $t('待处理请求：') }}{{ summary.requests.pending || 0 }}</span>
        <span class="stat">{{ $t('上门中：') }}{{ summary.orders.on_site || 0 }}</span>
        <span class="stat">{{ $t('待审索赔：') }}{{ summary.claims_pending || 0 }}</span>
      </div>
    </div>

    <el-tabs v-model="tab" @tab-change="loadAll">
      <!-- 服务请求 -->
      <el-tab-pane :label="$t('服务请求')" name="requests">
        <div class="filters">
          <el-input v-model="requests.keyword" :placeholder="$t('单号 / 客户 / 电话')" clearable style="width:220px" @keyup.enter="requests.page = 1; loadRequests()" />
          <el-select v-model="requests.status" :placeholder="$t('状态')" clearable style="width:140px" @change="requests.page = 1; loadRequests()">
            <el-option v-for="(label, value) in REQUEST_STATUS" :key="value" :label="$t(label)" :value="value" />
          </el-select>
          <el-button @click="requests.page = 1; loadRequests()">{{ $t('查询') }}</el-button>
          <div style="flex:1"></div>
          <el-button type="primary" @click="openReq">{{ $t('+ 新建请求') }}</el-button>
        </div>
        <el-table :data="requests.items" v-loading="loading" border stripe>
          <el-table-column prop="request_no" :label="$t('请求单号')" width="170" />
          <el-table-column prop="customer_name" :label="$t('客户')" width="110" />
          <el-table-column prop="customer_phone" :label="$t('电话')" width="130" />
          <el-table-column :label="$t('类型')" width="90"><template #default="{ row }">{{ $t(CATEGORY[row.category] || row.category) }}</template></el-table-column>
          <el-table-column :label="$t('优先级')" width="90"><template #default="{ row }">{{ $t(PRIORITY[row.priority] || row.priority) }}</template></el-table-column>
          <el-table-column prop="project_no" :label="$t('关联项目')" width="140" />
          <el-table-column prop="assigned_to_name" :label="$t('处理人')" width="100" />
          <el-table-column :label="$t('状态')" width="100"><template #default="{ row }">{{ $t(REQUEST_STATUS[row.status] || row.status) }}</template></el-table-column>
          <el-table-column prop="created_at" :label="$t('创建时间')" width="170" />
          <el-table-column :label="$t('操作')" width="110" fixed="right">
            <template #default="{ row }">
              <el-button v-if="isManager && ['pending','assigned'].includes(row.status)" link type="primary" @click="openAssign(row)">{{ $t('派工') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- 服务工单 -->
      <el-tab-pane :label="$t('服务工单')" name="orders">
        <div class="filters">
          <el-input v-model="orders.keyword" :placeholder="$t('工单号 / 工程师 / 客户')" clearable style="width:220px" @keyup.enter="orders.page = 1; loadOrders()" />
          <el-select v-model="orders.status" :placeholder="$t('状态')" clearable style="width:140px" @change="orders.page = 1; loadOrders()">
            <el-option v-for="(label, value) in ORDER_STATUS" :key="value" :label="$t(label)" :value="value" />
          </el-select>
          <el-button @click="orders.page = 1; loadOrders()">{{ $t('查询') }}</el-button>
        </div>
        <el-table :data="orders.items" v-loading="loading" border stripe>
          <el-table-column prop="order_no" :label="$t('工单号')" width="170" />
          <el-table-column prop="request_no" :label="$t('请求单号')" width="170" />
          <el-table-column prop="customer_name" :label="$t('客户')" width="110" />
          <el-table-column prop="project_no" :label="$t('项目')" width="140" />
          <el-table-column prop="engineer_name" :label="$t('工程师')" width="100" />
          <el-table-column :label="$t('状态')" width="100"><template #default="{ row }">{{ $t(ORDER_STATUS[row.status] || row.status) }}</template></el-table-column>
          <el-table-column :label="$t('成本')" width="100"><template #default="{ row }">{{ money(row.total_cost) }}</template></el-table-column>
          <el-table-column prop="created_at" :label="$t('创建时间')" width="170" />
          <el-table-column :label="$t('操作')" width="180" fixed="right">
            <template #default="{ row }">
              <el-button v-if="isField && ['created','dispatched'].includes(row.status)" link type="primary" @click="startOrder(row)">{{ $t('开始上门') }}</el-button>
              <el-button v-if="isField && ['on_site','dispatched'].includes(row.status)" link type="success" @click="openComplete(row)">{{ $t('完成') }}</el-button>
              <el-button v-if="isManager && row.status === 'completed'" link @click="quickFeedback(row)">{{ $t('回访') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- 质保索赔 -->
      <el-tab-pane :label="$t('质保索赔')" name="claims">
        <div class="filters">
          <el-input v-model="claims.keyword" :placeholder="$t('索赔单号 / 项目号')" clearable style="width:220px" @keyup.enter="claims.page = 1; loadClaims()" />
          <el-select v-model="claims.status" :placeholder="$t('状态')" clearable style="width:140px" @change="claims.page = 1; loadClaims()">
            <el-option v-for="(label, value) in CLAIM_STATUS" :key="value" :label="$t(label)" :value="value" />
          </el-select>
          <el-button @click="claims.page = 1; loadClaims()">{{ $t('查询') }}</el-button>
          <div style="flex:1"></div>
          <el-button type="primary" @click="openClaim">{{ $t('+ 提交索赔') }}</el-button>
        </div>
        <el-table :data="claims.items" v-loading="loading" border stripe>
          <el-table-column prop="claim_no" :label="$t('索赔单号')" width="170" />
          <el-table-column prop="project_no" :label="$t('项目号')" width="140" />
          <el-table-column prop="customer_name" :label="$t('客户')" width="110" />
          <el-table-column prop="issue_type" :label="$t('问题类型')" width="120" />
          <el-table-column :label="$t('申报金额')" width="110"><template #default="{ row }">{{ money(row.claim_amount) }}</template></el-table-column>
          <el-table-column :label="$t('核准金额')" width="110"><template #default="{ row }">{{ money(row.approved_amount) }}</template></el-table-column>
          <el-table-column :label="$t('状态')" width="100"><template #default="{ row }">{{ $t(CLAIM_STATUS[row.status] || row.status) }}</template></el-table-column>
          <el-table-column prop="created_at" :label="$t('提交时间')" width="170" />
          <el-table-column :label="$t('操作')" width="100" fixed="right">
            <template #default="{ row }">
              <el-button v-if="isManager && ['submitted','reviewing'].includes(row.status)" link type="primary" @click="openReview(row)">{{ $t('审核') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>
    </el-tabs>

    <!-- 新建请求 -->
    <el-dialog v-model="reqDialog" :title="$t('新建服务请求')" width="520px">
      <el-form label-width="90px">
        <el-form-item :label="$t('客户姓名')" required><el-input v-model="reqForm.customer_name" /></el-form-item>
        <el-form-item :label="$t('联系电话')"><el-input v-model="reqForm.customer_phone" /></el-form-item>
        <el-form-item :label="$t('关联项目ID')"><el-input v-model.number="reqForm.project_id" :placeholder="$t('可留空')" /></el-form-item>
        <el-form-item :label="$t('类型')">
          <el-select v-model="reqForm.category" style="width:100%">
            <el-option v-for="(label, value) in CATEGORY" :key="value" :label="$t(label)" :value="value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('优先级')">
          <el-select v-model="reqForm.priority" style="width:100%">
            <el-option v-for="(label, value) in PRIORITY" :key="value" :label="$t(label)" :value="value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('标题')"><el-input v-model="reqForm.title" /></el-form-item>
        <el-form-item :label="$t('问题描述')"><el-input v-model="reqForm.description" type="textarea" :rows="3" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="reqDialog = false">{{ $t('取消') }}</el-button><el-button type="primary" @click="submitReq">{{ $t('提交') }}</el-button></template>
    </el-dialog>

    <!-- 派工 -->
    <el-dialog v-model="assignDialog" :title="$t('派工')" width="480px">
      <el-form label-width="90px">
        <el-form-item :label="$t('工程师')" required>
          <el-select v-model="assignForm.engineer_id" style="width:100%">
            <el-option v-for="eng in engineers" :key="eng.id" :label="$t('{name}（{role}）', { name: eng.name, role: $t(ROLE_LABEL[eng.role] || eng.role) })" :value="eng.id" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('计划时间')"><el-date-picker v-model="assignForm.scheduled_at" type="datetime" style="width:100%" /></el-form-item>
        <el-form-item :label="$t('说明')"><el-input v-model="assignForm.description" type="textarea" :rows="2" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="assignDialog = false">{{ $t('取消') }}</el-button><el-button type="primary" @click="submitAssign">{{ $t('确认派工') }}</el-button></template>
    </el-dialog>

    <!-- 完成工单 -->
    <el-dialog v-model="completeDialog" :title="$t('完成工单 {orderNo}', { orderNo: completeForm.order_no })" width="480px">
      <el-form label-width="90px">
        <el-form-item :label="$t('处理方案')" required><el-input v-model="completeForm.solution" type="textarea" :rows="3" /></el-form-item>
        <el-form-item :label="$t('人工费')"><el-input-number v-model="completeForm.labor_cost" :min="0" :precision="2" style="width:100%" /></el-form-item>
        <el-form-item :label="$t('材料费')"><el-input-number v-model="completeForm.material_cost" :min="0" :precision="2" style="width:100%" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="completeDialog = false">{{ $t('取消') }}</el-button><el-button type="primary" @click="submitComplete">{{ $t('提交') }}</el-button></template>
    </el-dialog>

    <!-- 提交索赔 -->
    <el-dialog v-model="claimDialog" :title="$t('提交质保索赔')" width="480px">
      <el-form label-width="90px">
        <el-form-item :label="$t('项目ID')" required><el-input v-model.number="claimForm.project_id" /></el-form-item>
        <el-form-item :label="$t('问题类型')"><el-input v-model="claimForm.issue_type" :placeholder="$t('如 组件损坏 / 逆变器故障')" /></el-form-item>
        <el-form-item :label="$t('申报金额')"><el-input-number v-model="claimForm.claim_amount" :min="0" :precision="2" style="width:100%" /></el-form-item>
        <el-form-item :label="$t('说明')"><el-input v-model="claimForm.description" type="textarea" :rows="3" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="claimDialog = false">{{ $t('取消') }}</el-button><el-button type="primary" @click="submitClaim">{{ $t('提交') }}</el-button></template>
    </el-dialog>

    <!-- 审核索赔 -->
    <el-dialog v-model="reviewDialog" :title="$t('审核 {claimNo}', { claimNo: reviewForm.claim_no })" width="460px">
      <el-form label-width="90px">
        <el-form-item :label="$t('结论')">
          <el-radio-group v-model="reviewForm.status">
            <el-radio label="approved">{{ $t('通过') }}</el-radio>
            <el-radio label="rejected">{{ $t('驳回') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="$t('核准金额')"><el-input-number v-model="reviewForm.approved_amount" :min="0" :precision="2" style="width:100%" /></el-form-item>
        <el-form-item :label="$t('审核意见')"><el-input v-model="reviewForm.review_note" type="textarea" :rows="2" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="reviewDialog = false">{{ $t('取消') }}</el-button><el-button type="primary" @click="submitReview">{{ $t('提交') }}</el-button></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.stat { color: #606266; font-size: 13px; margin-left: 12px; }
</style>
