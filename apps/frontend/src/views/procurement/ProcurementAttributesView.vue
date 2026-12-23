<script setup>
import { reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { get, put } from '@/api/client';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';

// 采购业务属性（是否可采购 / 是否需要补货 / 供应商是否还供货）：归属采购管理模块统一维护
const tableRef = ref(null);
const filters = reactive({
  keyword: '', can_purchase: '', need_replenishment: '', supplier_supplying: '',
});
const dialog = ref(false);
const saving = ref(false);
const current = ref(null);
const form = reactive({ can_purchase: 1, need_replenishment: 0, supplier_supplying: 1 });

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size });
  if (filters.keyword) query.set('keyword', filters.keyword);
  if (filters.can_purchase !== '') query.set('can_purchase', filters.can_purchase);
  if (filters.need_replenishment !== '') query.set('need_replenishment', filters.need_replenishment);
  if (filters.supplier_supplying !== '') query.set('supplier_supplying', filters.supplier_supplying);
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/procurement/product-attributes?${query.toString()}`);
}

function load() { tableRef.value?.reload(); }

function openEdit(row) {
  current.value = row;
  form.can_purchase = Number(row.can_purchase) ? 1 : 0;
  form.need_replenishment = Number(row.need_replenishment) ? 1 : 0;
  form.supplier_supplying = Number(row.supplier_supplying) ? 1 : 0;
  dialog.value = true;
}

async function save() {
  saving.value = true;
  try {
    await put(`/procurement/product-attributes/${current.value.product_id}`, {
      can_purchase: form.can_purchase,
      need_replenishment: form.need_replenishment,
      supplier_supplying: form.supplier_supplying,
    });
    ElMessage.success(t('采购业务属性已保存'));
    dialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('采购业务属性') }}</div>
    </div>

    <el-alert type="info" :closable="false" show-icon class="mb12"
      :title="$t('采购业务属性统一由采购管理维护：是否可采购、是否需要补货、供应商是否还供货；产品管理模块不重复配置。')" />

    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('编码 / 产品名称 / 品牌 / 型号 / 供应商')" clearable
        style="width:280px" @keyup.enter="load" />
      <el-select v-model="filters.can_purchase" :placeholder="$t('是否可采购')" clearable style="width:130px" @change="load">
        <el-option :label="$t('是')" :value="1" />
        <el-option :label="$t('否')" :value="0" />
      </el-select>
      <el-select v-model="filters.need_replenishment" :placeholder="$t('是否需要补货')" clearable style="width:140px" @change="load">
        <el-option :label="$t('是')" :value="1" />
        <el-option :label="$t('否')" :value="0" />
      </el-select>
      <el-select v-model="filters.supplier_supplying" :placeholder="$t('供应商是否还供货')" clearable style="width:170px" @change="load">
        <el-option :label="$t('是')" :value="1" />
        <el-option :label="$t('否')" :value="0" />
      </el-select>
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 340px)">
      <el-table-column prop="code" :label="$t('编码')" min-width="110" sortable="custom" />
      <el-table-column prop="name" :label="$t('产品名称')" min-width="200" sortable="custom" />
      <el-table-column prop="category" :label="$t('分类')" min-width="110">
        <template #default="{ row }">{{ $t(row.category || '-') }}</template>
      </el-table-column>
      <el-table-column :label="$t('品牌 / 型号')" min-width="180">
        <template #default="{ row }">{{ [row.brand, row.model].filter(Boolean).join(' / ') || '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('供应商')" min-width="160">
        <template #default="{ row }">{{ row.supplier_name || '-' }}</template>
      </el-table-column>
      <el-table-column prop="can_purchase" :label="$t('是否可采购')" width="120" align="center" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="Number(row.can_purchase) ? 'success' : 'info'">
            {{ Number(row.can_purchase) ? $t('是') : $t('否') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="need_replenishment" :label="$t('是否需要补货')" width="130" align="center" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="Number(row.need_replenishment) ? 'warning' : 'info'">
            {{ Number(row.need_replenishment) ? $t('是') : $t('否') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="supplier_supplying" :label="$t('供应商是否还供货')" width="160" align="center" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="Number(row.supplier_supplying) ? 'success' : 'danger'">
            {{ Number(row.supplier_supplying) ? $t('是') : $t('否') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="updated_at" :label="$t('最近更新')" min-width="160" sortable="custom" />
      <el-table-column :label="$t('操作')" width="140" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openEdit(row)">{{ $t('维护属性') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t('维护采购业务属性')" width="520px">
      <el-form label-width="150px">
        <el-form-item :label="$t('产品')">
          <span>{{ current?.code }} {{ current?.name }}</span>
        </el-form-item>
        <el-form-item :label="$t('是否可采购')">
          <el-radio-group v-model="form.can_purchase">
            <el-radio :value="1">{{ $t('是') }}</el-radio>
            <el-radio :value="0">{{ $t('否') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="$t('是否需要补货')">
          <el-radio-group v-model="form.need_replenishment">
            <el-radio :value="1">{{ $t('是') }}</el-radio>
            <el-radio :value="0">{{ $t('否') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="$t('供应商是否还供货')">
          <el-radio-group v-model="form.supplier_supplying">
            <el-radio :value="1">{{ $t('是') }}</el-radio>
            <el-radio :value="0">{{ $t('否') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <div class="muted">{{ $t('以上属性仅在采购管理模块维护和展示；产品在售状态请在产品管理模块维护。') }}</div>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.mb12 { margin-bottom: 12px; }
</style>
