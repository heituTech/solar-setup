<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del, api } from '@/api/client';
import { ROLE_LABEL } from '@/utils/format';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';
import PhoneInput from '@/components/PhoneInput.vue';

const tableRef = ref(null);
const options = ref({ stores: [], suppliers: [] });
const filters = reactive({ keyword: '', role: '', store_id: '', supplier_id: '', show_supplier: false });
const dialog = ref(false);
const editingId = ref(null);
const editingSupplierId = ref(null);
const deleteDialog = ref(false);
const deleteTarget = ref(null);
const deleteEmail = ref('');
const deleteCode = ref('');
const codeSending = ref(false);
const deleting = ref(false);
const form = reactive({ username: '', password: '', name: '', role: 'store_clerk', store_id: null, store_ids: [], supplier_id: null, phone: '', email: '', status: 'active' });
const MULTI_STORE_ROLES = ['electrical_engineer', 'structural_engineer', 'construction_captain'];
const needEngineerStores = (role) => MULTI_STORE_ROLES.includes(role);
// 供应商账号必须绑定一个供应商
const needSupplier = (role) => role === 'supplier';
const supplierLabel = (id) => {
  const item = (options.value.suppliers || []).find((supplier) => Number(supplier.id) === Number(id));
  return item ? `${item.code || ''} ${item.name}`.trim() : '-';
};
// 角色标签配色：外部供应商账号与内部员工区分
const ROLE_TAG = {
  admin: 'danger', store_manager: 'warning', store_clerk: 'primary', supplier: 'success',
  finance: 'info', warehouse: 'info', electrical_engineer: 'info', structural_engineer: 'info',
  construction_captain: 'info',
};
const roleTag = (role) => ROLE_TAG[role] || 'info';
// admin 为系统根账号，永久保留：不提供删除入口
const isProtected = (row) => String(row.username || '').toLowerCase() === 'admin';
function storeLabel(row) {
  if (needEngineerStores(row.role) && Array.isArray(row.store_ids) && row.store_ids.length) {
    return row.store_ids
      .map((id) => (options.value.stores.find((store) => Number(store.id) === Number(id)) || {}).name)
      .filter(Boolean).join(' / ');
  }
  return (options.value.stores.find((store) => Number(store.id) === Number(row.store_id)) || {}).name || '-';
}
const ROLES = computed(() => Object.entries(ROLE_LABEL)
  .filter(([value]) => value !== 'applicant')
  .map(([value, label]) => ({ value, label: t(label) })));
const needStore = (role) => ['store_manager', 'store_clerk'].includes(role);

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: filters.keyword, role: filters.role });
  if (filters.store_id) params.set('store_id', filters.store_id);
  if (filters.supplier_id) params.set('supplier_id', filters.supplier_id);
  if (filters.show_supplier) params.set('include_supplier', '1');
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/auth/users?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }
// 新建供应商账号时默认初始密码 123456，便于管理员直接交付给供应商
function onRoleChange(role) {
  if (!editingId.value && role === 'supplier' && !form.password) form.password = '123456';
}
function openCreate() {
  Object.assign(form, {
    username: '', password: '', name: '', role: 'store_clerk',
    store_id: options.value.stores[0]?.id || null, store_ids: [], supplier_id: null,
    phone: '', email: '', status: 'active',
  });
  editingId.value = null;
  editingSupplierId.value = null;
  dialog.value = true;
}
function openEdit(row) {
  Object.assign(form, {
    username: row.username, password: '', name: row.name,
    role: row.role === 'applicant' ? '' : row.role,
    store_id: row.store_id,
    store_ids: Array.isArray(row.store_ids) ? row.store_ids.map(Number) : (row.store_id ? [Number(row.store_id)] : []),
    supplier_id: row.supplier_id || null,
    phone: row.phone, email: row.email,
    status: row.status === 'disabled' ? 'disabled' : 'active',
  });
  editingId.value = row.id;
  editingSupplierId.value = row.supplier_id || null;
  dialog.value = true;
}
async function save() {
  if (!form.role) return ElMessage.warning(t('请选择角色'));
  if (needEngineerStores(form.role) && !form.store_ids.length) {
    return ElMessage.warning(t('请选择服务门店'));
  }
  if (needSupplier(form.role) && !form.supplier_id) {
    return ElMessage.warning(t('请选择供应商'));
  }
  // 换绑供应商属于高风险操作：数据范围立即变化，保存前二次确认
  if (editingId.value && needSupplier(form.role)
    && Number(form.supplier_id) !== Number(editingSupplierId.value)) {
    try {
      await ElMessageBox.confirm(
        t('换绑供应商后，该账号将只能看到新供应商的产品，原供应商数据立即不可见，确认换绑？'),
        t('提示'), { confirmButtonText: t('确认换绑'), cancelButtonText: t('取消'), type: 'warning' }
      );
    } catch { return; }
  }
  try {
    const payload = { ...form };
    if (needEngineerStores(form.role)) {
      payload.store_ids = form.store_ids.map(Number);
      delete payload.store_id;
    } else {
      delete payload.store_ids;
    }
    if (needSupplier(form.role)) {
      payload.supplier_id = Number(form.supplier_id);
      delete payload.store_id;
    } else {
      delete payload.supplier_id;
    }
    if (editingId.value) {
      if (!payload.password) delete payload.password;
      await patch(`/auth/users/${editingId.value}`, payload);
    } else {
      delete payload.status;
      await post('/auth/users', payload);
    }
    ElMessage.success(t('已保存'));
    dialog.value = false;
    await load();
  } catch (error) {
    const map = {
      role_required: t('请选择角色'), store_required: t('请选择门店'), store_not_found: t('请选择门店'),
      engineer_stores_required: t('请选择服务门店'),
      supplier_required: t('请选择供应商'), supplier_not_found: t('请选择供应商'),
      username_required: t('请输入登录账号'), username_exists: t('登录账号已存在'),
      phone_exists: t('该手机号已被其他账号使用'),
      invalid_username: t('登录账号需为 3-60 位字母、数字或 _ . -'),
      cannot_modify_protected_account: t('admin 账号不可修改登录账号'),
    };
    ElMessage.error(map[error.code] || error.message || t('保存失败'));
  }
}
async function enable(row) {
  if (row.role === 'applicant') {
    openEdit(row);
    ElMessage.info(t('请选择角色并保存后启用'));
    return;
  }
  try {
    await patch(`/auth/users/${row.id}`, { status: 'active' });
    ElMessage.success(t('已启用'));
    await load();
  } catch (error) { ElMessage.error(error.message || t('保存失败')); }
}
async function disable(row) {
  try {
    await ElMessageBox.confirm(t('确认停用账号「{name}」？', { name: row.username }), t('提示'), {
      confirmButtonText: t('确认停用'), cancelButtonText: t('取消'), type: 'warning',
    });
    await del(`/auth/users/${row.id}`);
    ElMessage.success(t('已停用'));
    await load();
  } catch (error) { if (error !== 'cancel') ElMessage.error(error.message); }
}

function openDelete(row) {
  if (isProtected(row)) return ElMessage.warning(t('admin 账号不可删除'));
  deleteTarget.value = row;
  deleteEmail.value = '';
  deleteCode.value = '';
  deleteDialog.value = true;
}
async function sendDeleteCode() {
  if (!deleteTarget.value) return;
  codeSending.value = true;
  try {
    const data = await post(`/auth/users/${deleteTarget.value.id}/delete-code`);
    deleteEmail.value = data.email || '';
    ElMessage.success(t('验证码已发送至 {email}', { email: data.email }));
  } catch (error) { ElMessage.error(error.message); } finally { codeSending.value = false; }
}
async function confirmDelete() {
  if (!/^\d{6}$/.test(deleteCode.value)) return ElMessage.warning(t('请输入 6 位验证码'));
  deleting.value = true;
  try {
    await api(`/auth/users/${deleteTarget.value.id}/hard`, { method: 'DELETE', body: { code: deleteCode.value } });
    ElMessage.success(t('账号已永久删除'));
    deleteDialog.value = false;
    await load();
  } catch (error) { ElMessage.error(error.message); } finally { deleting.value = false; }
}

const handoverDialog = ref(false);
const handoverSource = ref(null);
const handoverSummary = ref(null);
const handoverTargets = ref([]);
const handoverForm = reactive({ to_user_id: null });
const handoverLoading = ref(false);
const handoverSaving = ref(false);

async function openHandover(row) {
  handoverSource.value = row;
  handoverSummary.value = null;
  handoverForm.to_user_id = null;
  handoverDialog.value = true;
  handoverLoading.value = true;
  try {
    const [summary, ownerData] = await Promise.all([
      get(`/project/user-handover/${row.id}`),
      get('/project/leads/owners'),
    ]);
    handoverSummary.value = summary;
    handoverTargets.value = (ownerData.items || []).filter((user) => (
      Number(user.id) !== Number(row.id)
      && Number(user.store_id) === Number(row.store_id)
      && user.status === 'active'
    ));
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    handoverLoading.value = false;
  }
}

async function submitHandover() {
  if (!handoverForm.to_user_id) return ElMessage.warning(t('请选择接任销售'));
  handoverSaving.value = true;
  try {
    const result = await post('/project/user-handover', {
      from_user_id: handoverSource.value.id,
      to_user_id: handoverForm.to_user_id,
    });
    const counts = result.transferred || {};
    ElMessage.success(t('已移交：线索 {leads} 条、商机 {prospects} 个、客户 {customers} 个', {
      leads: counts.leads || 0, prospects: counts.prospects || 0, customers: counts.customers || 0,
    }));
    handoverDialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('移交失败'));
  } finally {
    handoverSaving.value = false;
  }
}

onMounted(async () => { options.value = await get('/master/options'); });
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('账号管理') }}</div>
      <el-button type="primary" @click="openCreate">+ {{ $t('新增账号') }}</el-button>
    </div>
    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('账号 / 姓名 / 电话')" clearable style="width:220px" @keyup.enter="load" />
      <el-select v-model="filters.role" :placeholder="$t('角色')" clearable style="width:160px" @change="load">
        <el-option v-for="role in ROLES" :key="role.value" :value="role.value" :label="role.label" />
      </el-select>
      <el-select v-model="filters.store_id" :placeholder="$t('门店')" clearable filterable style="width:200px" @change="load">
        <el-option v-for="store in options.stores" :key="store.id" :value="store.id" :label="store.name" />
      </el-select>
      <el-select v-model="filters.supplier_id" :placeholder="$t('供应商')" clearable filterable style="width:240px" @change="load">
        <el-option v-for="item in options.suppliers" :key="item.id" :value="item.id"
          :label="`${item.code || ''} ${item.name}`.trim()" />
      </el-select>
      <el-checkbox v-model="filters.show_supplier" @change="load">{{ $t('显示供应商账号') }}</el-checkbox>
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>
    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 300px)">
      <el-table-column prop="username" :label="$t('账号')" min-width="130" sortable="custom" />
      <el-table-column prop="name" :label="$t('姓名')" min-width="120" sortable="custom" />
      <el-table-column prop="role" :label="$t('角色')" min-width="120" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="roleTag(row.role)">{{ $t(ROLE_LABEL[row.role] || row.role) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="store_id" :label="$t('门店')" min-width="160" sortable="custom">
        <template #default="{ row }">{{ storeLabel(row) }}</template>
      </el-table-column>
      <el-table-column prop="supplier_id" :label="$t('供应商')" min-width="160">
        <template #default="{ row }">{{ row.supplier_id ? supplierLabel(row.supplier_id) : '-' }}</template>
      </el-table-column>
      <el-table-column prop="phone" :label="$t('电话')" min-width="140" sortable="custom" />
      <el-table-column prop="email" :label="$t('邮箱')" min-width="180" sortable="custom" />
      <el-table-column prop="status" :label="$t('状态')" width="100" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'active' ? 'success' : row.status === 'pending' ? 'warning' : 'danger'">
            {{ row.status === 'active' ? $t('启用') : row.status === 'pending' ? $t('待审核') : $t('停用') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="$t('操作')" width="380" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openEdit(row)">{{ $t('编辑') }}</el-button>
          <el-button v-if="['store_manager', 'store_clerk'].includes(row.role)" size="small" text type="primary"
            @click="openHandover(row)">{{ $t('离职移交') }}</el-button>
          <el-button v-if="row.status !== 'active'" size="small" text type="success" @click="enable(row)">{{ $t('启用') }}</el-button>
          <el-button v-if="row.status === 'active'" size="small" text type="warning" @click="disable(row)">{{ $t('停用') }}</el-button>
          <el-button v-if="!isProtected(row)" size="small" text type="danger" @click="openDelete(row)">{{ $t('删除') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="editingId ? $t('编辑账号') : $t('新增账号')" width="520px">
      <el-form label-width="90px">
        <el-form-item :label="$t('账号')" required><el-input v-model="form.username" /></el-form-item>
        <el-form-item :label="$t('密码')" :required="!editingId">
          <el-input v-model="form.password" type="password" show-password
            :placeholder="editingId ? $t('留空表示不修改') : (needSupplier(form.role) ? $t('默认 123456，可修改') : $t('至少 6 位'))" />
        </el-form-item>
        <el-form-item :label="$t('姓名')" required><el-input v-model="form.name" /></el-form-item>
        <el-form-item :label="$t('角色')">
          <el-select v-model="form.role" :placeholder="$t('请选择角色')" style="width:100%" @change="onRoleChange">
            <el-option v-for="role in ROLES" :key="role.value" :value="role.value" :label="role.label" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="needEngineerStores(form.role)" :label="$t('服务门店')" required>
          <el-select v-model="form.store_ids" multiple filterable :placeholder="$t('请选择可服务门店')" style="width:100%">
            <el-option v-for="store in options.stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="needStore(form.role)" :label="$t('所属门店')" required>
          <el-select v-model="form.store_id" :placeholder="$t('请选择门店')" style="width:100%">
            <el-option v-for="store in options.stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="needSupplier(form.role)" :label="$t('供应商')" required>
          <el-select v-model="form.supplier_id" filterable :placeholder="$t('请选择供应商')" style="width:100%">
            <el-option v-for="item in options.suppliers" :key="item.id" :value="item.id"
              :label="`${item.code || ''} ${item.name}`.trim()" />
          </el-select>
        </el-form-item>
        <el-alert v-if="needSupplier(form.role)" type="info" :closable="false" show-icon style="margin-bottom:12px"
          :title="$t('供应商账号只能查看绑定供应商的产品并维护供货价（成本价），看不到销售价和其他业务模块。')" />
        <el-form-item v-if="editingId" :label="$t('状态')">
          <el-switch v-model="form.status" active-value="active" inactive-value="disabled" />
          <span class="muted" style="margin-left:8px">{{ form.status === 'active' ? $t('启用') : $t('停用') }}</span>
        </el-form-item>
        <el-form-item :label="$t('电话')">
          <PhoneInput :key="editingId || 'new'" v-model="form.phone" :placeholder="$t('请输入手机号')" />
        </el-form-item>
        <el-form-item :label="$t('邮箱')"><el-input v-model="form.email" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="save">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="handoverDialog" :title="$t('离职移交')" width="580px">
      <p class="muted">
        {{ $t('移交后，该销售名下未完成的线索、在途商机与在服务客户将转给接任销售；已成交业绩与已关闭客户保留原归属。') }}
      </p>
      <div v-loading="handoverLoading">
        <el-descriptions v-if="handoverSummary" :column="3" border size="small" class="mt12">
          <el-descriptions-item :label="$t('待移交线索')">{{ handoverSummary.leads }}</el-descriptions-item>
          <el-descriptions-item :label="$t('待移交商机')">{{ handoverSummary.prospects }}</el-descriptions-item>
          <el-descriptions-item :label="$t('待移交客户')">{{ handoverSummary.customers }}</el-descriptions-item>
        </el-descriptions>
        <el-form label-width="100px" class="mt12">
          <el-form-item :label="$t('接任销售')" required>
            <el-select v-model="handoverForm.to_user_id" filterable style="width:100%"
              :placeholder="$t('请选择同店接任销售')">
              <el-option v-for="user in handoverTargets" :key="user.id" :value="user.id"
                :label="`${user.name}（${user.username}）`" />
            </el-select>
          </el-form-item>
        </el-form>
      </div>
      <template #footer>
        <el-button @click="handoverDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="handoverSaving" :disabled="!handoverForm.to_user_id"
          @click="submitHandover">{{ $t('确认移交') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="deleteDialog" :title="$t('永久删除账号')" width="520px">
      <el-alert type="error" :closable="false" show-icon
        :title="$t('删除后不可恢复，相关历史记录中的账号信息将无法显示')" />
      <p class="mt12">
        {{ $t('即将永久删除账号：{name}', { name: deleteTarget ? `${deleteTarget.username}（${deleteTarget.name}）` : '' }) }}
      </p>
      <el-form label-width="90px" class="mt12">
        <el-form-item :label="$t('验证邮箱')">
          <div style="display:flex;gap:8px;width:100%">
            <el-input :model-value="deleteEmail || 'mincanzhang@gmail.com'" disabled />
            <el-button :loading="codeSending" @click="sendDeleteCode">{{ $t('发送验证码') }}</el-button>
          </div>
        </el-form-item>
        <el-form-item :label="$t('验证码')">
          <el-input v-model="deleteCode" maxlength="6" :placeholder="$t('请输入 6 位验证码')" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="deleteDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="danger" :loading="deleting" :disabled="deleteCode.length !== 6" @click="confirmDelete">
          {{ $t('确认永久删除') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>
