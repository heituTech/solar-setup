<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { del, get, post, put } from '@/api/client';
import { money } from '@/utils/format';
import { MATERIAL_TAGS } from '@/utils/materialCategory';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';
import ProductBatchOperationDialog from '@/components/ProductBatchOperationDialog.vue';

// 批量上架/下架弹框（由产品主数据页迁移至本页，仅产品定价页签可用，接口仍为 admin 专属）
const batchSaleVisible = ref(false);

// 门店零售分物料标签默认毛利率（34/40/40，落库可维护；项目订单统一 30% 不受影响）
const defaultsVisible = ref(false);
const defaultsSaving = ref(false);
const marginDefaults = reactive({
  main_material: 34,
  electrical_auxiliary: 40,
  structural_material: 40,
});

async function loadMarginDefaults() {
  try {
    const data = await get('/sales/product-pricing/margin-defaults');
    if (data && data.rules) Object.assign(marginDefaults, data.rules);
  } catch {
    // 接口异常时保留内置兜底值，不阻塞页面
  }
}

async function saveMarginDefaults() {
  for (const tag of MATERIAL_TAGS) {
    const rate = Number(marginDefaults[tag.value]);
    if (!Number.isFinite(rate) || rate <= 0 || rate >= 100) {
      ElMessage.warning(t('毛利率需在 0（含）至 100（不含）之间'));
      return;
    }
  }
  defaultsSaving.value = true;
  try {
    const data = await put('/sales/product-pricing/margin-defaults', { rules: { ...marginDefaults } });
    if (data && data.rules) Object.assign(marginDefaults, data.rules);
    const affected = Number(data?.affected || 0);
    ElMessage.success(
      affected > 0
        ? t('默认零售毛利率已保存，已联动更新 {count} 个沿用默认口径的物料售价', { count: affected })
        : t('默认零售毛利率已保存')
    );
    defaultsVisible.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    defaultsSaving.value = false;
  }
}

const route = useRoute();
const router = useRouter();
const tableRef = ref(null);
const pricingTarget = ref(route.query.target === 'service' ? 'service' : 'product');
// 与产品主数据页面一致的筛选维度：关键字 / 分类 / 分类标签 / 在售状态（停用产品不展示）
const filters = reactive({
  keyword: '',
  category: '',
  material_tag: '',
  sale_status: '',
  service_pricing_mode: '',
});
const options = ref({ product_categories: [] });
const dialog = ref(false);
const saving = ref(false);
const current = ref(null);
const isMobile = ref(typeof window !== 'undefined' && window.innerWidth <= 768);
const form = reactive({
  target: 'product',
  margin_mode: 'rate',
  margin_rate: 30,
  margin_amount: 0,
  service_pricing_mode: 'fixed',
  sale_price: 0,
  service_ratio_module: 0,
  service_ratio_inverter: 0,
  service_ratio_battery: 0,
  min_service_price: null,
});

const previewSale = computed(() => {
  const cost = Number(current.value?.cost_price || 0);
  if (form.margin_mode === 'amount') {
    return Math.round((cost + Number(form.margin_amount || 0)) * 100) / 100;
  }
  const rate = Number(form.margin_rate);
  if (!Number.isFinite(rate) || rate < 0 || rate >= 100) return 0;
  return Math.round((cost / (1 - rate / 100)) * 100) / 100;
});

function percentText(value) {
  const rate = Number(value);
  if (!Number.isFinite(rate)) return '-';
  return `${Math.round(rate * 100) / 100}%`;
}

// 项目开单价 = 成本价 / (1 - 项目毛利率)，与采购页口径一致
function projectSalePrice(row) {
  const cost = Number(row?.cost_price || 0);
  if (cost <= 0) return null;
  const rate = Number(row?.project_margin_rate || 0);
  if (!Number.isFinite(rate) || rate <= 0 || rate >= 100) return null;
  return Math.round((cost / (1 - rate / 100)) * 100) / 100;
}

function goSystemSettings() {
  router.push('/system/settings');
}

function handleViewportResize() {
  isMobile.value = window.innerWidth <= 768;
}

async function loadOptions() {
  try {
    const data = await get('/master/options');
    options.value = { product_categories: (data && data.product_categories) || [] };
  } catch (error) {
    options.value = { product_categories: [] };
  }
}
async function openServiceFromRouteQuery() {
  if (route.query.target !== 'service') return;
  const productId = Number(route.query.product_id);
  if (!Number.isInteger(productId) || productId < 1) return;
  try {
    const row = await get(`/sales/product-pricing/${productId}`);
    pricingTarget.value = 'service';
    openConfig(row);
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  }
}

onMounted(() => {
  window.addEventListener('resize', handleViewportResize, { passive: true });
  loadOptions();
  loadMarginDefaults();
  openServiceFromRouteQuery();
});
onBeforeUnmount(() => window.removeEventListener('resize', handleViewportResize));

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size, keyword: filters.keyword });
  query.set('target', pricingTarget.value === 'service' ? 'service' : 'product');
  if (filters.category) query.set('category', filters.category);
  if (pricingTarget.value === 'product') {
    if (filters.material_tag) query.set('material_tag', filters.material_tag);
    if (filters.sale_status) query.set('sale_status', filters.sale_status);
  } else if (filters.service_pricing_mode) {
    query.set('service_pricing_mode', filters.service_pricing_mode);
  }
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/sales/product-pricing?${query.toString()}`);
}
function load() { tableRef.value?.reload(); }

function openConfig(row) {
  current.value = row;
  if (pricingTarget.value === 'service' || row.product_type === 'service') {
    Object.assign(form, {
      target: 'service',
      margin_mode: 'manual',
      margin_rate: 0,
      margin_amount: 0,
      service_pricing_mode: row.service_pricing_mode === 'ratio' ? 'ratio' : 'fixed',
      sale_price: Number(row.sale_price || 0),
      service_ratio_module: Number(row.service_ratio_module || 0),
      service_ratio_inverter: Number(row.service_ratio_inverter || 0),
      service_ratio_battery: Number(row.service_ratio_battery || 0),
      min_service_price: row.min_service_price === null || row.min_service_price === undefined
        ? null : Number(row.min_service_price),
    });
  } else {
    Object.assign(form, {
      target: 'product',
      margin_mode: row.margin_mode === 'amount' ? 'amount' : 'rate',
      margin_rate: Number(row.margin_rate === null || row.margin_rate === undefined ? 30 : row.margin_rate),
      margin_amount: Number(row.margin_amount || 0),
      service_pricing_mode: 'fixed',
      sale_price: 0,
      service_ratio_module: 0,
      service_ratio_inverter: 0,
      service_ratio_battery: 0,
      min_service_price: null,
    });
  }
  dialog.value = true;
}

// 上下架操作弹窗（admin 专属）
const saleDialog = ref(false);
const saleSaving = ref(false);
const saleCurrent = ref(null);
const saleForm = reactive({
  mode: 'immediate', // immediate / scheduled
  effective_at: '',
  reason: '',
});

function openSaleStatusDialog(row) {
  saleCurrent.value = row;
  saleForm.mode = 'immediate';
  saleForm.effective_at = '';
  saleForm.reason = '';
  saleDialog.value = true;
}

async function submitSaleStatus() {
  const row = saleCurrent.value;
  if (!row) return;
  const targetStatus = row.sale_status === 'on_sale' ? 'off_sale' : 'on_sale';
  // 下架必须填原因
  if (targetStatus === 'off_sale' && !saleForm.reason.trim()) {
    ElMessage.warning(t('请填写下架原因'));
    return;
  }
  // 定时模式校验时间
  let effectiveAt = null;
  if (saleForm.mode === 'scheduled') {
    if (!saleForm.effective_at) {
      ElMessage.warning(t('请选择生效时间'));
      return;
    }
    effectiveAt = new Date(saleForm.effective_at).toISOString();
  }
  // 二次确认
  const actionText = targetStatus === 'on_sale' ? t('上架') : t('下架');
  const modeText = saleForm.mode === 'scheduled' ? t('（定时生效）') : t('（立即执行）');
  try {
    await ElMessageBox.confirm(
      t('确认对「{name}」执行{action}{modeText}？', { name: row.name, action: actionText, modeText: modeText }),
      t('操作确认'),
      { confirmButtonText: t('确认执行'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch {
    return; // 用户取消
  }
  saleSaving.value = true;
  try {
    const result = await post(`/pdm/products/${row.product_id || row.id}/sale-status`, {
      sale_status: targetStatus,
      reason: targetStatus === 'off_sale' ? saleForm.reason.trim() : null,
      effective_at: effectiveAt,
    });
    if (result.scheduled) {
      ElMessage.success(t('已创建定时任务，将于 {time} 执行', { time: result.effective_at }));
    } else {
      ElMessage.success(targetStatus === 'on_sale' ? t('商品已上架') : t('商品已下架'));
    }
    saleDialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error?.message || t('操作失败，请稍后重试'));
  } finally {
    saleSaving.value = false;
  }
}

async function save() {
  if (form.target === 'service') {
    if (form.service_pricing_mode === 'fixed') {
      const price = Number(form.sale_price);
      if (!Number.isFinite(price) || price < 0) return ElMessage.warning(t('请输入有效的服务销售价'));
    }
    for (const key of ['service_ratio_module', 'service_ratio_inverter', 'service_ratio_battery']) {
      const ratio = Number(form[key]);
      if (!Number.isFinite(ratio) || ratio < 0 || ratio > 100) {
        return ElMessage.warning(t('服务比例需在 0 至 100 之间'));
      }
    }
    if (form.min_service_price !== null && form.min_service_price !== '') {
      const minPrice = Number(form.min_service_price);
      if (!Number.isFinite(minPrice) || minPrice < 0) return ElMessage.warning(t('最低服务价不能小于 0'));
    }
  } else if (form.margin_mode === 'rate') {
    const rate = Number(form.margin_rate);
    if (!Number.isFinite(rate) || rate < 0 || rate >= 100) {
      return ElMessage.warning(t('毛利率需在 0（含）至 100（不含）之间'));
    }
  } else if (!Number.isFinite(Number(form.margin_amount)) || Number(form.margin_amount) < 0) {
    return ElMessage.warning(t('毛利额不能小于 0'));
  }

  saving.value = true;
  try {
    const payload = form.target === 'service'
      ? {
          margin_mode: 'manual',
          service_pricing_mode: form.service_pricing_mode,
          sale_price: form.service_pricing_mode === 'fixed' ? Number(form.sale_price || 0) : 0,
          service_ratio_module: Number(form.service_ratio_module || 0),
          service_ratio_inverter: Number(form.service_ratio_inverter || 0),
          service_ratio_battery: Number(form.service_ratio_battery || 0),
          min_service_price: form.min_service_price === '' ? null : form.min_service_price,
        }
      : {
          margin_mode: form.margin_mode,
          margin_rate: form.margin_mode === 'rate' ? Number(form.margin_rate) : undefined,
          margin_amount: form.margin_mode === 'amount' ? Number(form.margin_amount) : undefined,
        };
    await put(`/sales/product-pricing/${current.value.product_id}`, payload);
    ElMessage.success(form.target === 'service' ? t('服务定价已保存') : t('销售价已自动核算并确认'));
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
  <div class="page pricing-page">
    <div class="page-header pricing-header">
      <div class="page-title">{{ $t('销售状态和价格') }}</div>
      <div class="pricing-header__actions">
        <el-button v-if="pricingTarget === 'product'" @click="goSystemSettings">
          {{ $t('项目毛利率默认') }}
        </el-button>
        <el-button v-if="pricingTarget === 'product'" @click="defaultsVisible = true">
          {{ $t('零售毛利率默认') }}
        </el-button>
        <el-button v-if="pricingTarget === 'product'" @click="batchSaleVisible = true">
          {{ $t('批量上下架操作') }}
        </el-button>
        <el-radio-group v-model="pricingTarget" size="default">
          <el-radio-button value="product">{{ $t('产品定价') }}</el-radio-button>
          <el-radio-button value="service">{{ $t('服务定价') }}</el-radio-button>
        </el-radio-group>
      </div>
    </div>

    <!-- 批量上架/下架：按供应商或品牌维度（自产品主数据页迁移，业务逻辑不变） -->
    <ProductBatchOperationDialog v-model="batchSaleVisible" kind="sale" @done="load" />

    <!-- 门店零售分标签默认毛利率维护 -->
    <el-dialog
      v-model="defaultsVisible"
      :title="$t('默认零售毛利率（按物料标签）')"
      :width="isMobile ? 'calc(100vw - 24px)' : '480px'"
      :label-position="isMobile ? 'top' : 'right'"
      :label-width="isMobile ? 'auto' : '120px'"
    >
      <el-alert
        type="info"
        :closable="false"
        show-icon
        class="mb12"
        :title="$t('新物料初始化销售定价时按所属标签套用默认毛利率；保存规则后，仍沿用旧默认毛利率的物料会按新毛利率联动重算售价，已单独配置毛利率或固定毛利额的产品保留其配置。项目毛利率为独立字段，默认 30%，请在「系统管理 → 系统设置」中维护，不受零售默认值影响。')"
      />
      <el-form>
        <el-form-item v-for="tag in MATERIAL_TAGS" :key="tag.value" :label="$t(tag.label)" required>
          <el-input-number
            v-model="marginDefaults[tag.value]"
            :min="0.01"
            :max="99.99"
            :precision="2"
            controls-position="right"
            class="margin-defaults-input"
          />
          <span class="margin-defaults-unit">%</span>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="defaultsVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="defaultsSaving" @click="saveMarginDefaults">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <el-alert
      v-if="pricingTarget === 'product'"
      type="info"
      :closable="false"
      show-icon
      class="mb12"
      :title="$t('成本价自动同步采购管理；在此配置毛利率或固定毛利额后，系统自动核算并确认销售价。')"
    />
    <el-alert
      v-else
      type="info"
      :closable="false"
      show-icon
      class="mb12"
      :title="$t('服务可设置固定售价；按比例计价的服务会在套餐测算时根据光伏板、逆变器和电池金额动态计算。')"
    />

    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('编码 / 名称 / 关键字')" clearable style="width:220px"
        @keyup.enter="load" />
      <el-select v-model="filters.category" :placeholder="$t('分类')" clearable style="width:150px" @change="load">
        <el-option
          v-for="item in options.product_categories.filter((c) => !['package', 'combination'].includes(c.value))"
          :key="item.value"
          :label="$t(item.label)"
          :value="item.value"
        />
      </el-select>

      <template v-if="pricingTarget === 'product'">
        <el-select v-model="filters.material_tag" :placeholder="$t('分类标签')" clearable style="width:150px" @change="load">
          <el-option v-for="item in MATERIAL_TAGS" :key="item.value" :label="$t(item.label)" :value="item.value" />
        </el-select>
        <el-select v-model="filters.sale_status" :placeholder="$t('在售状态')" clearable style="width:130px" @change="load">
          <el-option :label="$t('上架在售')" value="on_sale" />
          <el-option :label="$t('已下架')" value="off_sale" />
        </el-select>
      </template>
      <el-select
        v-else
        v-model="filters.service_pricing_mode"
        :placeholder="$t('计价方式')"
        clearable
        style="width:150px"
        @change="load"
      >
        <el-option :label="$t('固定价格')" value="fixed" />
        <el-option :label="$t('按比例计算')" value="ratio" />
      </el-select>

      <el-button type="primary" plain @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable
      :key="pricingTarget"
      ref="tableRef"
      :loader="fetchPage"
      :height="isMobile ? 'calc(100vh - 390px)' : 'calc(100vh - 340px)'"
    >
      <el-table-column prop="code" :label="$t('编码')" min-width="110" sortable="custom" />
      <el-table-column prop="name" :label="$pricingTarget === 'service' ? $t('服务名称') : $t('产品名称')" min-width="210" sortable="custom" />
      <el-table-column :label="$t('分类')" min-width="110">
        <template #default="{ row }">{{ row.category ? $t(row.category) : '-' }}</template>
      </el-table-column>

      <template v-if="pricingTarget === 'product'">
        <el-table-column :label="$t('品牌 / 型号')" min-width="170">
          <template #default="{ row }">{{ [row.brand, row.model].filter(Boolean).join(' / ') || '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('供应商')" min-width="160">
          <template #default="{ row }">{{ row.supplier_name || '-' }}</template>
        </el-table-column>
        <el-table-column prop="cost_price" :label="$t('采购成本价')" min-width="115" align="right" sortable="custom">
          <template #default="{ row }">{{ money(row.cost_price) }}</template>
        </el-table-column>
        <el-table-column
          prop="project_margin_rate"
          :label="$t('项目毛利率')"
          min-width="150"
          align="right"
          sortable="custom"
          label-class-name="margin-rate-header"
        >
          <template #default="{ row }">{{ percentText(row.project_margin_rate) }}</template>
        </el-table-column>
        <el-table-column
          prop="retail_margin_rate"
          :label="$t('零售毛利率')"
          min-width="165"
          align="right"
          sortable="custom"
          label-class-name="margin-rate-header"
        >
          <template #default="{ row }">
            <div class="margin-rate-cell">{{ percentText(row.retail_margin_rate) }}</div>
            <div v-if="row.margin_mode === 'amount'" class="margin-rate-sub">
              {{ $t('固定毛利额') }}：{{ money(row.margin_amount) }}
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="sale_price" :label="$t('零售价')" min-width="115" align="right" sortable="custom">
          <template #default="{ row }">{{ money(row.sale_price) }}</template>
        </el-table-column>
        <el-table-column :label="$t('项目开单价')" min-width="125" align="right">
          <template #default="{ row }">{{ projectSalePrice(row) === null ? '-' : money(projectSalePrice(row)) }}</template>
        </el-table-column>
        <el-table-column :label="$t('在售状态')" min-width="130">
          <template #default="{ row }">
            <el-tag :type="row.sale_status === 'on_sale' ? 'success' : 'info'" size="small">
              {{ row.sale_status === 'on_sale' ? $t('上架在售') : $t('已下架') }}
            </el-tag>
            <div v-if="row.off_sale_reason" class="off-reason">{{ row.off_sale_reason }}</div>
          </template>
        </el-table-column>
      </template>

      <template v-else>
        <el-table-column :label="$t('计价方式')" min-width="115">
          <template #default="{ row }">
            <el-tag :type="row.service_pricing_mode === 'ratio' ? 'warning' : 'success'" size="small">
              {{ row.service_pricing_mode === 'ratio' ? $t('按比例计算') : $t('固定价格') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('服务用途')" min-width="150">
          <template #default="{ row }">
            <div class="usage-tags">
              <el-tag v-if="Number(row.service_retail_enabled)" size="small" type="success">{{ $t('可零售') }}</el-tag>
              <el-tag v-if="Number(row.service_package_enabled)" size="small" type="warning">{{ $t('套餐服务') }}</el-tag>
              <span v-if="!Number(row.service_retail_enabled) && !Number(row.service_package_enabled)">-</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column :label="$t('销售价 / 比例')" min-width="210">
          <template #default="{ row }">
            <div v-if="row.service_pricing_mode === 'fixed'" class="service-price-fixed">
              <b>{{ money(row.sale_price) }}</b>
            </div>
            <div v-else class="ratio-summary">
              <span>{{ $t('光伏板') }} {{ Number(row.service_ratio_module || 0) }}%</span>
              <span>{{ $t('逆变器') }} {{ Number(row.service_ratio_inverter || 0) }}%</span>
              <span>{{ $t('电池') }} {{ Number(row.service_ratio_battery || 0) }}%</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="min_service_price" :label="$t('最低服务价')" min-width="120" align="right" sortable="custom">
          <template #default="{ row }">{{ row.min_service_price === null || row.min_service_price === undefined ? '-' : money(row.min_service_price) }}</template>
        </el-table-column>
      </template>

      <el-table-column :label="$t('核算时间')" min-width="160">
        <template #default="{ row }">{{ row.calculated_at || row.updated_at || '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('操作')" width="200" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click="openConfig(row)">
            {{ pricingTarget === 'service' ? $t('配置价格') : $t('配置毛利') }}
          </el-button>
          <el-button
            v-if="pricingTarget === 'product'"
            size="small"
            text
            :type="row.sale_status === 'on_sale' ? 'warning' : 'success'"
            @click="openSaleStatusDialog(row)"
          >
            {{ row.sale_status === 'on_sale' ? $t('下架') : $t('上架') }}
          </el-button>
        </template>
      </el-table-column>
    </ScrollTable>

    <!-- 上下架操作弹窗（admin 专属） -->
    <el-dialog
      v-model="saleDialog"
      :title="saleCurrent?.sale_status === 'on_sale' ? $t('商品下架') : $t('商品上架')"
      :width="isMobile ? 'calc(100vw - 24px)' : '500px'"
      :label-position="isMobile ? 'top' : 'right'"
      :label-width="isMobile ? 'auto' : '110px'"
    >
      <el-form>
        <el-form-item :label="$t('商品')">
          <span>{{ saleCurrent?.code }} {{ saleCurrent?.name }}</span>
        </el-form-item>
        <el-form-item :label="$t('执行方式')" required>
          <el-radio-group v-model="saleForm.mode">
            <el-radio value="immediate">{{ $t('立即执行') }}</el-radio>
            <el-radio value="scheduled">{{ $t('定时生效') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="saleForm.mode === 'scheduled'" :label="$t('生效时间')" required>
          <el-date-picker
            v-model="saleForm.effective_at"
            type="datetime"
            placeholder="YYYY-MM-DD HH:mm"
            style="width:100%"
          />
        </el-form-item>
        <el-form-item
          v-if="saleCurrent?.sale_status === 'on_sale'"
          :label="$t('下架原因')"
          required
        >
          <el-input
            v-model="saleForm.reason"
            type="textarea"
            :rows="3"
            maxlength="200"
            show-word-limit
            :placeholder="$t('请填写下架原因，将记录到操作日志中')"
          />
        </el-form-item>
        <el-alert
          v-if="saleCurrent?.sale_status === 'on_sale' && saleForm.mode === 'immediate'"
          type="warning"
          :closable="false"
          show-icon
          :title="$t('立即下架后，前端销售渠道将不再展示该商品，客户无法下单。')"
        />
        <el-alert
          v-if="saleCurrent?.sale_status === 'off_sale' && saleForm.mode === 'immediate'"
          type="info"
          :closable="false"
          show-icon
          :title="$t('立即上架后，商品将在前端销售渠道正常展示并可下单。')"
        />
      </el-form>
      <template #footer>
        <el-button @click="saleDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saleSaving" @click="submitSaleStatus">
          {{ $t('确认执行') }}
        </el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="dialog"
      :title="form.target === 'service' ? $t('配置服务定价') : $t('配置销售毛利')"
      :width="isMobile ? 'calc(100vw - 24px)' : '540px'"
      :label-position="isMobile ? 'top' : 'right'"
      :label-width="isMobile ? 'auto' : '112px'"
    >
      <el-form class="pricing-form">
        <el-form-item :label="form.target === 'service' ? $t('服务') : $t('产品')">
          <span>{{ current?.code }} {{ current?.name }}</span>
        </el-form-item>

        <template v-if="form.target === 'product'">
          <el-form-item :label="$t('采购成本价')">
            <b>{{ money(current?.cost_price || 0) }}</b>
          </el-form-item>
          <el-form-item :label="$t('定价方式')">
            <el-radio-group v-model="form.margin_mode">
              <el-radio value="rate">{{ $t('毛利率(%)') }}</el-radio>
              <el-radio value="amount">{{ $t('固定毛利额') }}</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item v-if="form.margin_mode === 'rate'" :label="$t('毛利率(%)')" required>
            <el-input-number v-model="form.margin_rate" :min="0" :max="99.99" :precision="2" class="full-input" />
          </el-form-item>
          <el-form-item v-else :label="$t('固定毛利额')" required>
            <el-input-number v-model="form.margin_amount" :min="0" :precision="2" class="full-input" />
          </el-form-item>
          <el-form-item :label="$t('核算销售价')">
            <b>{{ money(previewSale) }}</b>
            <span class="muted formula-hint">
              {{ form.margin_mode === 'rate' ? t('售价 = 成本价 ÷（1 - 毛利率）') : t('售价 = 成本价 + 固定毛利额') }}
            </span>
          </el-form-item>
        </template>

        <template v-else>
          <el-form-item v-if="current?.service_description" :label="$t('服务简介')">
            <div class="service-description">{{ current.service_description }}</div>
          </el-form-item>
          <el-form-item :label="$t('计价方式')" required>
            <el-radio-group v-model="form.service_pricing_mode">
              <el-radio value="fixed">{{ $t('固定价格') }}</el-radio>
              <el-radio value="ratio">{{ $t('按比例计算') }}</el-radio>
            </el-radio-group>
          </el-form-item>

          <el-form-item v-if="form.service_pricing_mode === 'fixed'" :label="$t('服务销售价')" required>
            <el-input-number v-model="form.sale_price" :min="0" :precision="2" class="full-input" />
          </el-form-item>

          <template v-else>
            <el-form-item :label="$t('光伏板价格比例')">
              <el-input-number v-model="form.service_ratio_module" :min="0" :max="100" :precision="2" class="ratio-input" />
              <span class="ratio-unit">%</span>
            </el-form-item>
            <el-form-item :label="$t('逆变器价格比例')">
              <el-input-number v-model="form.service_ratio_inverter" :min="0" :max="100" :precision="2" class="ratio-input" />
              <span class="ratio-unit">%</span>
            </el-form-item>
            <el-form-item :label="$t('电池价格比例')">
              <el-input-number v-model="form.service_ratio_battery" :min="0" :max="100" :precision="2" class="ratio-input" />
              <span class="ratio-unit">%</span>
            </el-form-item>
            <el-alert
              type="warning"
              :closable="false"
              class="mb12"
              :title="$t('服务项售价 = 套餐内光伏板金额 × 光伏板比例 + 套餐内逆变器金额 × 逆变器比例 + 套餐内电池金额 × 电池比例')"
            />
          </template>

          <el-form-item :label="$t('最低服务价')">
            <el-input-number
              v-model="form.min_service_price"
              :min="0"
              :precision="2"
              :value-on-clear="null"
              class="full-input"
            />
          </el-form-item>
        </template>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">
          {{ form.target === 'service' ? $t('保存服务定价') : $t('保存并确认销售价') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.mb12 { margin-bottom: 12px; }
.pricing-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.pricing-header__actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}
.usage-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.margin-defaults-input { width: 200px; max-width: calc(100% - 40px); }
.margin-defaults-unit { margin-left: 8px; color: var(--el-text-color-secondary); }
.margin-rate-cell { font-variant-numeric: tabular-nums; }
.margin-rate-sub { margin-top: 2px; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.35; }
:deep(.margin-rate-header .cell) {
  white-space: normal;
  line-height: 1.35;
  padding-top: 6px;
  padding-bottom: 6px;
}
@media (max-width: 768px) {
  .margin-defaults-input { width: calc(100% - 40px); }
}
.ratio-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  color: #6b7280;
  font-size: 12px;
  line-height: 1.5;
}
.service-price-fixed b { color: #16a34a; }
.off-reason { margin-top: 2px; font-size: 12px; color: #9ca3af; line-height: 1.3; max-width: 200px; word-break: break-word; }
/* 弹窗表单：输入框自适应撑满、数字右对齐，单位贴右固定列 */
.pricing-form :deep(.el-form-item__content) {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 8px;
}
.pricing-form :deep(.el-input-number) {
  flex: 1 1 auto;
  min-width: 0;
  width: auto;
}
.pricing-form :deep(.el-input-number .el-input__inner) {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.pricing-form :deep(.el-radio-group) { flex: 1 1 auto; min-width: 0; }
.pricing-form .service-description { flex: 1 1 100%; min-width: 0; }
/* 固定同宽：三个 ratio 输入框与价格输入框严格等宽，不受 label 长短影响
   （优先级高于 .pricing-form :deep(.el-input-number) 的 flex:1 覆盖） */
.pricing-form :deep(.el-input-number.full-input) { flex: 0 0 220px; width: 220px; }
.pricing-form :deep(.el-input-number.ratio-input) { flex: 0 0 220px; width: 220px; }
.ratio-unit { color: #6b7280; flex: 0 0 auto; min-width: 1.6em; text-align: right; }
.formula-hint { margin-left: 10px; font-size: 12px; }
.service-description {
  color: #4b5563;
  font-size: 13px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
}
@media (max-width: 768px) {
  .pricing-header {
    align-items: stretch;
    flex-direction: column;
  }
  .pricing-header__actions { width: 100%; }
  .pricing-header__actions .el-button { flex: 1 1 100%; min-height: 42px; }
  .pricing-header :deep(.el-radio-group) { width: 100%; }
  .pricing-header :deep(.el-radio-button) { width: 50%; }
  .pricing-header :deep(.el-radio-button__inner) { width: 100%; }
  .pricing-form :deep(.el-form-item__content) { align-items: stretch; }
  .pricing-form :deep(.el-input-number.full-input),
  .pricing-form :deep(.el-input-number.ratio-input) { flex: 1 1 100%; width: 100%; }
  .formula-hint { display: block; margin: 6px 0 0; }
}
</style>
