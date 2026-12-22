<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { Close } from '@element-plus/icons-vue';
import { get, post } from '@/api/client';
import { money } from '@/utils/format';
import { t } from '@/i18n';
import ProductPicker from '@/components/ProductPicker.vue';
import SelectPopupButton from '@/components/SelectPopupButton.vue';
import ProductSelectionPanel from '@/components/ProductSelectionPanel.vue';
import {
  formatProductSelectionLabel, productSelectionTypeLabel, productSelectionTypeTagType,
} from '@/utils/productSelection';

// 套餐模拟器：产品主数据与项目订单共用，支持产品、产品组合、服务、服务组合
const PACKAGE_GROUPS = [
  { key: 'product', label: '产品' },
  { key: 'combination', label: '产品组合' },
  { key: 'service', label: '服务' },
  { key: 'service_package', label: '服务组合' },
];
const PICKER_TYPES = ['material', 'combination', 'service', 'service_package'];

const props = defineProps({
  options: { type: Object, default: () => ({ products: [], product_categories: [] }) },
  extraProducts: { type: Array, default: () => [] },
  showCost: { type: Boolean, default: false },
  showTemplate: { type: Boolean, default: false },
  showMinPrice: { type: Boolean, default: false },
});

const form = defineModel('form', { type: Object, required: true });
const lines = defineModel('lines', { type: Array, required: true });

const pickedProducts = ref(new Map());
const componentMap = computed(() => {
  const map = new Map((props.options.products || []).map((item) => [Number(item.id), item]));
  for (const item of props.extraProducts || []) map.set(Number(item.id), item);
  for (const [id, item] of pickedProducts.value) map.set(Number(id), item);
  return map;
});

function groupOfProduct(product) {
  if (!product) return 'product';
  if (product.product_type === 'combination') return 'combination';
  if (product.product_type === 'service') return 'service';
  if (product.product_type === 'service_package') return 'service_package';
  return 'product';
}

function groupLines(group) {
  return lines.value
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => (line.group || 'product') === group);
}
const activeGroups = computed(() => PACKAGE_GROUPS.filter((group) => groupLines(group.key).length));

function componentOf(id) {
  return componentMap.value.get(Number(id));
}
function componentLabel(id) {
  return formatProductSelectionLabel(componentOf(id));
}

// 套餐模拟器实时预览：比例服务项按当前套餐内光伏板/逆变器/电池金额动态计算
const preview = ref(null);
let previewTimer = null;
let previewSeq = 0;

async function loadPreview() {
  const valid = lines.value.filter((line) => line.component_product_id && Number(line.qty) > 0);
  if (!valid.length) {
    preview.value = null;
    return;
  }
  const seq = ++previewSeq;
  try {
    const data = await post('/pdm/package-preview', {
      lines: valid.map((line) => ({
        component_product_id: Number(line.component_product_id),
        qty: Number(line.qty),
      })),
    });
    if (seq === previewSeq) preview.value = data;
  } catch {
    if (seq === previewSeq) preview.value = null;
  }
}

watch(() => lines.value.map((line) => `${line.component_product_id}:${line.qty}`).join('|'), () => {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(loadPreview, 200);
}, { immediate: true });

onBeforeUnmount(() => clearTimeout(previewTimer));

function fallbackAmount(index) {
  const line = lines.value[index];
  const product = componentMap.value.get(Number(line?.component_product_id));
  return Number(product?.sale_price || 0) * Number(line?.qty || 0);
}
function lineAmount(index) {
  const current = preview.value;
  if (current && Array.isArray(current.lines) && current.lines.length === lines.value.length) {
    const amount = Number(current.lines[index]?.amount);
    if (Number.isFinite(amount)) return amount;
  }
  return fallbackAmount(index);
}
const totalSale = computed(() => {
  if (preview.value && Number.isFinite(Number(preview.value.total_sale_price))) {
    return Number(preview.value.total_sale_price);
  }
  return lines.value.reduce((sum, line) => {
    const product = componentMap.value.get(Number(line.component_product_id));
    return sum + Number(product?.sale_price || 0) * Number(line.qty || 0);
  }, 0);
});
const totalCost = computed(() => {
  if (props.showCost && preview.value && Number.isFinite(Number(preview.value.total_cost_price))) {
    return Number(preview.value.total_cost_price);
  }
  return lines.value.reduce((sum, line) => {
    const product = componentMap.value.get(Number(line.component_product_id));
    return sum + Number(product?.cost_price || 0) * Number(line.qty || 0);
  }, 0);
});
const margin = computed(() => {
  if (Number.isFinite(Number(preview.value?.gross_margin))) return Number(preview.value.gross_margin);
  if (!totalSale.value) return 0;
  return Math.round((totalSale.value - totalCost.value) / totalSale.value * 10000) / 100;
});

// 组件选择
const pickerVisible = ref(false);
const pickerIndex = ref(-1);
const pickerTitle = computed(() => t('选择产品和服务'));
const pickerSelectedItems = computed(() => lines.value
  .map((line) => componentOf(line.component_product_id))
  .filter(Boolean));

function openPicker(index = -1) {
  pickerIndex.value = index;
  pickerVisible.value = true;
}
function onPickerSelect(row) {
  const productId = Number(row.id);
  const exists = lines.value.some((line, index) => Number(line.component_product_id) === productId
    && index !== pickerIndex.value);
  if (exists) {
    ElMessage.warning(t('该组件已在套餐中'));
    return;
  }
  const next = new Map(pickedProducts.value);
  next.set(productId, row);
  pickedProducts.value = next;
  const group = groupOfProduct(row);
  if (pickerIndex.value >= 0 && lines.value[pickerIndex.value]) {
    lines.value[pickerIndex.value].component_product_id = productId;
    lines.value[pickerIndex.value].group = group;
  } else {
    lines.value.push({ component_product_id: productId, qty: 1, group });
  }
}
function removeLine(index) {
  lines.value.splice(index, 1);
}

// 项目订单：可从产品主数据在售套餐载入后继续订制
const templatePackages = ref([]);
const templateId = ref(null);
async function loadTemplates() {
  try {
    const data = await get('/pdm/packages?page=1&page_size=100&package_status=on_sale');
    templatePackages.value = data.items || [];
  } catch {
    templatePackages.value = [];
  }
}
async function applyTemplate(id) {
  if (!id) return;
  try {
    const detail = await get(`/pdm/products/${id}`);
    const next = new Map(pickedProducts.value);
    for (const line of detail.components || []) {
      next.set(Number(line.component_product_id), {
        id: Number(line.component_product_id),
        code: line.component_code,
        name: line.component_name,
        unit: line.component_unit,
        product_type: line.component_product_type,
        category: line.component_category,
        sale_price: line.component_sale_price,
        cost_price: line.component_cost_price,
        service_pricing_mode: line.component_service_pricing_mode,
      });
    }
    pickedProducts.value = next;
    form.value.name = detail.name || form.value.name;
    form.value.name_en = detail.name_en || form.value.name_en;
    form.value.name_km = detail.name_km || form.value.name_km;
    form.value.spec = detail.spec || form.value.spec;
    lines.value = (detail.components || []).map((line) => ({
      component_product_id: Number(line.component_product_id),
      qty: Number(line.qty || 1),
      group: groupOfProduct({ product_type: line.component_product_type }),
    }));
    ElMessage.success(t('已载入主数据套餐，可继续订制'));
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  }
}
onMounted(() => {
  if (props.showTemplate) loadTemplates();
});

defineExpose({ applyTemplate });
</script>

<template>
  <div class="package-simulator">
    <el-form label-width="110px">
      <el-row :gutter="12">
        <el-col :xs="24" :sm="12">
          <el-form-item :label="$t('套餐名称')" required>
            <el-input v-model="form.name" />
          </el-form-item>
        </el-col>
        <el-col :xs="24" :sm="12">
          <el-form-item :label="$t('英文名称')">
            <el-input v-model="form.name_en" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="12">
        <el-col :xs="24" :sm="12">
          <el-form-item :label="$t('高棉语名称')">
            <el-input v-model="form.name_km" />
          </el-form-item>
        </el-col>
        <el-col :xs="24" :sm="12">
          <el-form-item :label="$t('说明')">
            <el-input v-model="form.spec" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-form-item v-if="showTemplate" :label="$t('主数据套餐')">
        <el-select v-model="templateId" clearable filterable style="width:100%"
          :placeholder="$t('可选：引用主数据在售套餐后继续订制')" @change="applyTemplate">
          <el-option v-for="item in templatePackages" :key="item.id" :value="item.id"
            :label="`${item.code} ${item.name}`" />
        </el-select>
      </el-form-item>
      <el-form-item :label="$t('组件清单')">
        <ProductSelectionPanel :empty="!lines.length" @add="openPicker()">
          <div class="component-lines" style="width:100%">
            <div v-for="group in activeGroups" :key="group.key" class="pkg-group">
              <div class="pkg-group-head">
                <span class="pkg-group-title">{{ $t(group.label) }}</span>
              </div>
              <div v-for="{ line, index } in groupLines(group.key)" :key="index"
                class="line-row product-selection-row">
                <el-tag v-if="componentOf(line.component_product_id)" class="product-selection-type-tag" size="small"
                  :type="productSelectionTypeTagType(componentOf(line.component_product_id).product_type)">
                  {{ productSelectionTypeLabel(componentOf(line.component_product_id).product_type) }}
                </el-tag>
                <SelectPopupButton class="picker-field" :model-value="componentLabel(line.component_product_id)"
                  :placeholder="$t('选择产品 / 服务')" @click="openPicker(index)" />
                <el-input-number v-model="line.qty" class="line-qty" :min="1" :precision="0" :step="1" />
                <span class="muted line-price">{{ money(lineAmount(index)) }}</span>
                <el-button class="line-delete" type="danger" circle plain :icon="Close"
                  :title="$t('删除')" :aria-label="$t('删除')" @click="removeLine(index)" />
              </div>
            </div>
          </div>
        </ProductSelectionPanel>
      </el-form-item>
      <el-row :gutter="12">
        <el-col :xs="24" :sm="12" :lg="showCost ? 8 : 24">
          <el-form-item :label="$t('套餐售价')"><b>{{ money(totalSale) }}</b></el-form-item>
        </el-col>
        <template v-if="showCost">
          <el-col :xs="24" :sm="12" :lg="8">
            <el-form-item :label="$t('套餐成本')"><b>{{ money(totalCost) }}</b></el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :lg="8">
            <el-form-item :label="$t('毛利率')"><b>{{ margin }}%</b></el-form-item>
          </el-col>
        </template>
      </el-row>
      <el-form-item v-if="showMinPrice" :label="$t('最低售价')">
        <el-input-number v-model="form.min_sale_price" :min="0" :precision="2" :value-on-clear="null" style="width:220px" />
        <span class="muted" style="margin-left:8px">{{ $t('促销后金额不得低于该价格，留空表示不限制') }}</span>
      </el-form-item>
      <div class="muted package-pricing-note">
        {{ $t('套餐售价与成本由组件价格自动汇总；比例服务项按套餐内光伏板、逆变器、电池金额计算') }}
      </div>
    </el-form>
    <ProductPicker v-model="pickerVisible" :title="pickerTitle" :types="PICKER_TYPES"
      service-usage="package" :selected-items="pickerSelectedItems" @select="onPickerSelect" />
  </div>
</template>

<style scoped>
.pkg-group { margin-bottom: 10px; }
.pkg-group:last-child { margin-bottom: 0; }
.pkg-group-head { display: flex; align-items: center; margin-bottom: 6px; }
.pkg-group-title { font-weight: 600; font-size: 13px; color: #606266; }
.component-lines .line-row {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr) 130px 110px 30px;
  gap: 8px;
  align-items: center;
}
.picker-field { width: 100%; min-width: 0; cursor: pointer; }
.component-lines .line-qty { width: 130px; }
.component-lines .line-price { width: 110px; text-align: right; }
.component-lines .line-delete { width: 30px; height: 30px; min-height: 30px; padding: 0; margin: 0; justify-self: end; }
.package-pricing-note { margin-left: 110px; }

@media (max-width: 768px) {
  /* 手机端：选择弹出框按钮占满第一行，第二行展示类型、数量、金额、删除 */
  .component-lines .line-row {
    grid-template-columns: 72px 96px minmax(0, 1fr) 36px;
    grid-template-areas:
      'picker picker picker picker'
      'tag qty price delete';
    row-gap: 6px;
  }
  .component-lines .picker-field { grid-area: picker; grid-column: 1 / -1; }
  .component-lines .product-selection-type-tag { grid-area: tag; justify-self: start; }
  .component-lines .line-qty { grid-area: qty; width: 96px !important; }
  .component-lines .line-price { grid-area: price; width: auto !important; text-align: right !important; }
  .component-lines .line-delete { grid-area: delete; }
  .package-pricing-note { margin-left: 0; }
}
</style>
