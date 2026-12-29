<script setup>
/**
 * 产品批量操作弹框（PDM 与 销售状态和价格 共用）
 *
 * kind='status'：批量启用/停用 → POST /pdm/products/batch-status（admin）
 * kind='sale'  ：批量上架/下架 → POST /pdm/products/batch-sale-status（admin，含通知）
 *
 * 业务逻辑与原 PdmView 内联实现完全一致：
 *  - 操作类型互斥单选（启用/停用 或 上架/下架）
 *  - 批量维度：按供应商 / 按品牌（二选一，范围非空校验）
 *  - 执行前 ElMessageBox 二次确认
 *  - 成功全局提示影响条数；失败全局错误提示
 */
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post } from '@/api/client';
import { t } from '@/i18n';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  // status=启用/停用；sale=上架/下架
  kind: { type: String, default: 'status' },
  // 父页面已加载的供应商/品牌（可选；未传时组件自行拉取 /master/options）
  suppliers: { type: Array, default: () => [] },
  brands: { type: Array, default: () => [] },
});
const emit = defineEmits(['update:modelValue', 'done']);

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});
const isMobile = ref(typeof window !== 'undefined' && window.innerWidth <= 768);
function onResize() { isMobile.value = window.innerWidth <= 768; }
if (typeof window !== 'undefined') window.addEventListener('resize', onResize, { passive: true });
onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('resize', onResize);
});

const saving = ref(false);
const localSuppliers = ref([]);
const localBrands = ref([]);
const optionsLoaded = ref(false);

const isStatus = computed(() => props.kind === 'status');
const title = computed(() => (isStatus.value ? t('批量启停操作') : t('批量上下架操作')));
const field = computed(() => (isStatus.value ? 'status' : 'sale_status'));
const endpoint = computed(() => (isStatus.value ? '/pdm/products/batch-status' : '/pdm/products/batch-sale-status'));
const actionOptions = computed(() => (isStatus.value
  ? [
      { value: 'active', label: t('启用'), type: 'success' },
      { value: 'inactive', label: t('停用'), type: 'info' },
    ]
  : [
      { value: 'on_sale', label: t('上架'), type: 'success' },
      { value: 'off_sale', label: t('下架'), type: 'warning' },
    ]));
const actionLabel = computed(() => actionOptions.value.find((x) => x.value === form.value)?.label || '');

const form = reactive({
  action: 'active',
  dimension: 'supplier',
  supplier_id: null,
  brand: '',
});

const supplierOptions = computed(() => (props.suppliers.length ? props.suppliers : localSuppliers.value));
const brandOptions = computed(() => {
  if (props.brands.length) return props.brands;
  return localBrands.value;
});

async function ensureOptions() {
  if (optionsLoaded.value) return;
  try {
    const data = await get('/master/options');
    localSuppliers.value = Array.isArray(data?.suppliers) ? data.suppliers : [];
    localBrands.value = [...new Set((data?.products || [])
      .map((item) => (item.brand || '').trim()).filter(Boolean))].sort();
    optionsLoaded.value = true;
  } catch (error) {
    // 选项加载失败不阻断弹框；供应商为空时仍可切换到品牌维度手动输入
    localSuppliers.value = [];
    localBrands.value = [];
  }
}

// 每次打开：按 kind 重置为默认操作与维度，避免上次选择残留
watch(() => props.modelValue, (open) => {
  if (!open) return;
  form.action = isStatus.value ? 'active' : 'on_sale';
  form.dimension = 'supplier';
  form.supplier_id = null;
  form.brand = '';
  ensureOptions();
});

async function submit() {
  const payload = { [field.value]: form.action };
  // 范围非空校验：必须选择供应商或填写品牌（与原逻辑一致的校验口径）
  if (form.dimension === 'supplier') {
    if (!form.supplier_id) return ElMessage.warning(t('请选择供应商'));
    payload.supplier_id = form.supplier_id;
  } else {
    if (!form.brand || !String(form.brand).trim()) return ElMessage.warning(t('请选择品牌'));
    payload.brand = String(form.brand).trim();
  }
  const label = actionLabel.value;
  try {
    await ElMessageBox.confirm(
      t('确认按所选维度批量{action}全部产品？', { action: label }),
      t('提示'),
      { confirmButtonText: t('确认执行'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch {
    return undefined; // 用户取消二次确认
  }
  saving.value = true;
  try {
    const res = await post(endpoint.value, payload);
    ElMessage.success(t('批量{action}完成，共影响 {count} 个产品', { action: label, count: res?.affected ?? 0 }));
    visible.value = false;
    emit('done', res);
  } catch (error) {
    ElMessage.error(error?.message || t('操作失败'));
  } finally {
    saving.value = false;
  }
  return undefined;
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="title"
    :width="isMobile ? 'calc(100vw - 24px)' : '520px'"
    :label-position="isMobile ? 'top' : 'right'"
    :label-width="isMobile ? 'auto' : '110px'"
    append-to-body
    class="product-batch-dialog"
  >
    <el-form>
      <el-form-item :label="$t('操作类型')" required>
        <el-radio-group v-model="form.action">
          <el-radio-button v-for="opt in actionOptions" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </el-radio-button>
        </el-radio-group>
        <span class="muted batch-dialog__hint">
          {{ isStatus ? $t('产品启用状态') : $t('产品在售状态') }}
        </span>
      </el-form-item>

      <el-form-item :label="$t('批量维度')">
        <el-radio-group v-model="form.dimension">
          <el-radio value="supplier">{{ $t('按供应商') }}</el-radio>
          <el-radio value="brand">{{ $t('按品牌') }}</el-radio>
        </el-radio-group>
      </el-form-item>

      <el-form-item v-if="form.dimension === 'supplier'" :label="$t('供应商')" required>
        <el-select v-model="form.supplier_id" filterable :placeholder="$t('请选择供应商')" class="batch-dialog__full">
          <el-option v-for="item in supplierOptions" :key="item.id" :label="item.name" :value="item.id" />
        </el-select>
      </el-form-item>
      <el-form-item v-else :label="$t('品牌')" required>
        <el-select v-model="form.brand" filterable allow-create :placeholder="$t('请选择品牌')" class="batch-dialog__full">
          <el-option v-for="item in brandOptions" :key="item" :label="item" :value="item" />
        </el-select>
      </el-form-item>

      <div class="muted batch-dialog__note">
        {{ $t('批量操作仅影响所选维度下的物料产品，不改变价格与库存数据。') }}
      </div>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">{{ $t('取消') }}</el-button>
      <el-button type="primary" :loading="saving" @click="submit">{{ $t('确认执行') }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.batch-dialog__hint { margin-left: 10px; }
.batch-dialog__full { width: 100%; }
.batch-dialog__note { line-height: 1.6; }
@media (max-width: 768px) {
  .batch-dialog__hint { display: block; margin: 8px 0 0; }
}
</style>
