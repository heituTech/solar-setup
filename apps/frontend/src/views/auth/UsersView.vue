<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del } from '@/api/client';
import { ROLE_LABEL } from '@/utils/format';
import { t } from '@/i18n';

const list = ref([]);
const total = ref(0);
const options = ref({ stores: [] });
const filters = reactive({ keyword: '', role: '', page: 1, page_size: 10 });
const loading = ref(false);
const dialog = ref(false);
const editingId = ref(null);
const form = reactive({ username: '', password: '', name: '', role: 'store_clerk', store_id: null, phone: '', email: '' });

const ROLES = computed(() => Object.entries(ROLE_LABEL).map(([value, label]) => ({ value, label: t(label) })));
const needStore = (role) => ['store_manager', 'store_clerk'].includes(role);

async function load() {
  loading.value = true;
  try {
    const data = await get(`/auth/users?page=${filters.page}&page_size=${filters.page_size}&keyword=${encodeURIComponent(filters.keyword)}&role=${filters.role}`);
    list.value = data.items;
    total.value = data.total;
  } finally { loading.value = false; }
}
function openCreate() {
  Object.assign(form, { username: '', password: '', name: '', role: 'store_clerk', store_id: options.value.stores[0]?.id || null, phone: '', email: '' });
  editingId.value = null;
  dialog.value = true;
}
function openEdit(row) {
  Object.assign(form, { username: row.username, password: '', name: row.name, role: row.role, store_id: row.store_id, phone: row.phone, email: row.email });
  editingId.value = row.id;
  dialog.value = true;
}
async function save() {
  try {
    const payload = { ...form };
    if (editingId.value) {
      if (!payload.password) delete payload.password;
      delete payload.username;
      await patch(`/auth/users/${editingId.value}`, payload);
    } else {
      await post('/auth/users', payload);
    }
    ElMessage.success(t('已保存'));
    dialog.value = false;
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

onMounted(async () => { options.value = await get('/master/options'); await load(); });
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('账号管理') }}</div>
      <el-button type="primary" @click="openCreate">+ {{ $t('新增账号') }}</el-button>
    </div>
    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('账号 / 姓名 / 电话')" clearable style="width:220px" @keyup.enter="filters.page = 1; load()" />
      <el-select v-model="filters.role" :placeholder="$t('角色')" clearable style="width:160px" @change="filters.page = 1; load()">
        <el-option v-for="role in ROLES" :key="role.value" :value="role.value" :label="role.label" />
      </el-select>
      <el-button @click="filters.page = 1; load()">{{ $t('查询') }}</el-button>
    </div>
    <el-table :data="list" v-loading="loading" border size="small">
      <el-table-column prop="username" :label="$t('账号')" width="130" />
      <el-table-column prop="name" :label="$t('姓名')" width="120" />
      <el-table-column :label="$t('角色')" width="120"><template #default="{ row }">{{ $t(ROLE_LABEL[row.role] || row.role) }}</template></el-table-column>
      <el-table-column :label="$t('门店')" width="140">
        <template #default="{ row }">{{ (options.stores.find((store) => store.id === row.store_id) || {}).name || '-' }}</template>
      </el-table-column>
      <el-table-column prop="phone" :label="$t('电话')" width="140" />
      <el-table-column prop="email" :label="$t('邮箱')" min-width="180" />
      <el-table-column :label="$t('状态')" width="90">
        <template #default="{ row }"><el-tag size="small" :type="row.status === 'active' ? 'success' : 'danger'">{{ row.status === 'active' ? $t('启用') : $t('停用') }}</el-tag></template>
      </el-table-column>
      <el-table-column :label="$t('操作')" width="130" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openEdit(row)">{{ $t('编辑') }}</el-button>
          <el-button size="small" text type="danger" @click="disable(row)">{{ $t('停用') }}</el-button>
        </template>
      </el-table-column>
    </el-table>
    <el-pagination class="mt12" layout="total, prev, pager, next" :total="total" :page-size="filters.page_size"
      v-model:current-page="filters.page" @current-change="load" />

    <el-dialog v-model="dialog" :title="editingId ? $t('编辑账号') : $t('新增账号')" width="520px">
      <el-form label-width="90px">
        <el-form-item :label="$t('账号')" required><el-input v-model="form.username" :disabled="Boolean(editingId)" /></el-form-item>
        <el-form-item :label="$t('密码')" :required="!editingId">
          <el-input v-model="form.password" type="password" show-password :placeholder="editingId ? $t('留空表示不修改') : $t('至少 6 位')" />
        </el-form-item>
        <el-form-item :label="$t('姓名')" required><el-input v-model="form.name" /></el-form-item>
        <el-form-item :label="$t('角色')">
          <el-select v-model="form.role" style="width:100%">
            <el-option v-for="role in ROLES" :key="role.value" :value="role.value" :label="role.label" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="needStore(form.role)" :label="$t('所属门店')" required>
          <el-select v-model="form.store_id" style="width:100%">
            <el-option v-for="store in options.stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('电话')"><el-input v-model="form.phone" /></el-form-item>
        <el-form-item :label="$t('邮箱')"><el-input v-model="form.email" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="save">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>
